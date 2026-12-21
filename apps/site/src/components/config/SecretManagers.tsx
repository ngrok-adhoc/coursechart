import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Tool = 'eso' | 'csi' | 'agent'

interface Node {
  name: string
  sub: string
  kind: 'store' | 'k8s' | 'pod'
}
interface Step {
  /** The link between nodes[link] and nodes[link + 1] that lights up, or null for none. */
  link: number | null
  /** Which way the data moves along it. */
  back?: boolean
  text: string
  /** Nodes that now hold the store's current version. */
  gets?: number[]
}
interface Pattern {
  label: string
  nodes: Node[]
  setup: Step[]
  rotate: Step[]
  facts: [string, string][]
}

const patterns: Record<Tool, Pattern> = {
  eso: {
    label: 'External Secrets',
    nodes: [
      { name: 'Vault', sub: 'or AWS, GCP, Azure…', kind: 'store' },
      { name: 'ESO controller', sub: 'Deployment', kind: 'k8s' },
      { name: 'Secret db-creds', sub: 'a normal Secret in etcd', kind: 'k8s' },
      { name: 'Pod', sub: 'volume or env', kind: 'pod' },
    ],
    setup: [
      { link: null, text: 'You create an ExternalSecret that names a SecretStore and the remote key to read.' },
      { link: 0, back: true, text: 'The controller logs in to the store with the SecretStore’s credentials and fetches the value.', gets: [1] },
      { link: 1, text: 'It writes an ordinary Kubernetes Secret, owned by the ExternalSecret.', gets: [2] },
      { link: 2, text: 'Pods use it like any other Secret. They never talk to Vault.', gets: [3] },
    ],
    rotate: [
      { link: null, text: 'Someone rotates the password in Vault. Kubernetes doesn’t know yet.' },
      { link: 0, back: true, text: 'At the next refreshInterval, the controller fetches again and sees the new value.', gets: [1] },
      { link: 1, text: 'It updates the Secret.', gets: [2] },
      { link: 2, text: 'Mounted files follow on the kubelet’s next sync. Env vars keep the old value until the pod restarts.', gets: [3] },
    ],
    facts: [
      ['Kubernetes Secret', 'Yes, synced into etcd'],
      ['Logs in to the store', 'The operator, using the SecretStore'],
      ['Picks up rotation', 'Every refreshInterval'],
    ],
  },
  csi: {
    label: 'CSI driver',
    nodes: [
      { name: 'Vault', sub: 'or AWS, GCP, Azure…', kind: 'store' },
      { name: 'Provider', sub: 'vault plugin, DaemonSet', kind: 'k8s' },
      { name: 'CSI driver', sub: 'DaemonSet on each node', kind: 'k8s' },
      { name: 'Pod', sub: 'csi volume, tmpfs', kind: 'pod' },
    ],
    setup: [
      { link: null, text: 'The pod has a csi volume that points at a SecretProviderClass. The kubelet asks the driver to mount it before the containers start.' },
      { link: 1, back: true, text: 'The driver calls the provider over gRPC and hands it the pod’s service account token.' },
      { link: 0, back: true, text: 'The provider logs in to Vault as the pod and fetches the value.', gets: [1] },
      { link: 1, text: 'It returns the contents to the driver.', gets: [2] },
      { link: 2, text: 'The driver writes them as files into a tmpfs volume. Only now does the container start.', gets: [3] },
    ],
    rotate: [
      { link: null, text: 'Someone rotates the password in Vault. The mounted file still holds the old value.' },
      { link: null, text: 'By default nothing re-fetches it: the pod sees the new value only when it restarts.' },
      { link: 1, back: true, text: 'With the alpha --enable-secret-rotation flag, the kubelet’s periodic republish lets the driver fetch again, at most every rotation-poll-interval (2m by default).' },
      { link: 0, back: true, text: 'The provider fetches the new value as the pod.', gets: [1] },
      { link: 2, text: 'The driver rewrites the files in the pod’s volume.', gets: [2, 3] },
    ],
    facts: [
      ['Kubernetes Secret', 'No, unless you add secretObjects to sync one'],
      ['Logs in to the store', 'The pod’s own service account'],
      ['Picks up rotation', 'On restart, or with the alpha rotation flag'],
    ],
  },
  agent: {
    label: 'Vault Agent',
    nodes: [
      { name: 'Vault', sub: 'Kubernetes auth method', kind: 'store' },
      { name: 'vault-agent', sub: 'sidecar in the pod', kind: 'pod' },
      { name: '/vault/secrets', sub: 'shared in-memory volume', kind: 'pod' },
      { name: 'App container', sub: 'reads a file', kind: 'pod' },
    ],
    setup: [
      { link: null, text: 'You annotate the pod with vault.hashicorp.com/agent-inject. A mutating webhook adds an init container and a vault-agent sidecar when the pod is created.' },
      { link: 0, text: 'The agent sends the pod’s service account token to Vault, which checks it with the Kubernetes TokenReview API.' },
      { link: 0, back: true, text: 'Vault maps the service account to a role and policy, and returns a Vault token and the secret.', gets: [1] },
      { link: 1, text: 'The agent renders it through a template into a file on the shared volume.', gets: [2] },
      { link: 2, text: 'The app reads the file. It never knows Vault exists.', gets: [3] },
    ],
    rotate: [
      { link: null, text: 'Someone rotates the password in Vault.' },
      { link: 0, back: true, text: 'The sidecar keeps running: it renews leases and fetches the secret again.', gets: [1] },
      { link: 1, text: 'It re-renders the file in place.', gets: [2, 3] },
      { link: null, text: 'The app sees the new value the next time it reads the file. Dynamic database credentials work the same way.' },
    ],
    facts: [
      ['Kubernetes Secret', 'No'],
      ['Logs in to the store', 'The pod’s own service account'],
      ['Picks up rotation', 'The sidecar re-renders the file'],
    ],
  },
}

const STEP_MS = 2600

/**
 * Three ways to get a value from an external secret manager into a pod: External Secrets Operator,
 * the Secrets Store CSI Driver, and the Vault Agent Injector. Each plays its setup, then a rotation in the store.
 * Lessons use it as <SecretManagers />.
 */
export function SecretManagers() {
  const [tool, setTool] = useState<Tool>('eso')
  const [phase, setPhase] = useState<'setup' | 'rotate'>('setup')
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(true)
  const p = patterns[tool]
  const steps = p[phase]
  const current = steps[step]
  const last = step === steps.length - 1

  useEffect(() => {
    if (!playing || last) return
    const id = window.setTimeout(() => setStep((s) => s + 1), STEP_MS)
    return () => window.clearTimeout(id)
  }, [playing, last, step, tool, phase])

  const version = phase === 'rotate' ? 2 : 1
  // What each node holds: v1 after setup ran, upgraded to v2 as rotate steps reach it.
  const held = p.nodes.map((_, n) => {
    if (n === 0) return version
    const reached = (list: Step[], upTo: number) => list.slice(0, upTo + 1).some((s) => s.gets?.includes(n))
    if (phase === 'setup') return reached(p.setup, step) ? 1 : 0
    return reached(p.rotate, step) ? 2 : 1
  })

  const choose = (t: Tool) => {
    setTool(t)
    setPhase('setup')
    setStep(0)
    setPlaying(true)
  }
  const rotate = () => {
    setPhase('rotate')
    setStep(0)
    setPlaying(true)
  }

  return (
    <div className="dg cs cs-ext">
      <div className="dg-tabs" role="tablist" aria-label="Integration">
        {(Object.keys(patterns) as Tool[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tool === t} className={tool === t ? 'is-on' : undefined} onClick={() => choose(t)}>
            {patterns[t].label}
          </button>
        ))}
      </div>

      <div className="cs-chain">
        {p.nodes.map((n, i) => (
          <div key={`${tool}-${i}`} className="cs-chain-item">
            {i > 0 && (
              <div className={`cs-hopline${current.link === i - 1 ? ' is-on' : ''}${current.link === i - 1 && current.back ? ' is-back' : ''}`} aria-hidden>
                <i />
              </div>
            )}
            <motion.div className={`cs-node is-${n.kind}${current.link === i || current.link === i - 1 ? ' is-active' : ''}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
              <b>{n.name}</b>
              <small>{n.sub}</small>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={held[i]} className={`cs-version is-v${held[i]}`} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>
                  {held[i] ? `v${held[i]}` : '—'}
                </motion.span>
              </AnimatePresence>
            </motion.div>
          </div>
        ))}
      </div>

      <ol className="cs-steps">
        {steps.map((s, i) => (
          <li key={`${tool}-${phase}-${i}`} className={i === step ? 'is-on' : i < step ? 'is-done' : undefined}>
            <button
              type="button"
              onClick={() => {
                setStep(i)
                setPlaying(false)
              }}
            >
              <span>{i + 1}</span>
              {s.text}
            </button>
          </li>
        ))}
      </ol>

      <div className="dg-actions">
        <button type="button" onClick={rotate} disabled={phase === 'setup' && !last}>
          Rotate in Vault <small>v1 → v2</small>
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            if (last) setStep(0)
            setPlaying((x) => last || !x)
          }}
        >
          {last ? 'Replay' : playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <dl className="cs-facts">
        {p.facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
