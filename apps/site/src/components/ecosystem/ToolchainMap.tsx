import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

type Node = 'app' | 'registry' | 'config' | 'agent' | 'terraform' | 'cloud' | 'cluster' | 'you'

const NODES: { id: Node; name: string; tools: string }[] = [
  { id: 'app', name: 'App repo + CI', tools: 'tests, builds the image' },
  { id: 'registry', name: 'Image registry', tools: 'stores web:1.4.2' },
  { id: 'config', name: 'Config repo', tools: 'Helm chart, Kustomize overlays' },
  { id: 'agent', name: 'GitOps agent', tools: 'Argo CD or Flux' },
  { id: 'terraform', name: 'Infrastructure code', tools: 'Terraform or OpenTofu' },
  { id: 'cloud', name: 'Cloud account', tools: 'network, managed cluster, nodes' },
  { id: 'cluster', name: 'Cluster', tools: 'the live objects' },
  { id: 'you', name: 'You', tools: 'kubectl, k9s, Lens, Headlamp' },
]

interface Step {
  from: Node
  to: Node
  /** What travels between the two, drawn as a packet flying from one to the other. */
  carries: string
  text: string
}

const SCENARIOS: { id: string; label: string; steps: Step[] }[] = [
  {
    id: 'cluster',
    label: 'Stand up a cluster',
    steps: [
      { from: 'terraform', to: 'cloud', carries: 'API calls', text: 'terraform apply creates the network, the managed cluster and its node group, in dependency order.' },
      { from: 'cloud', to: 'cluster', carries: 'nodes join', text: 'The cloud brings up the control plane and joins the nodes. Terraform records every object in its state.' },
      { from: 'terraform', to: 'agent', carries: 'Argo CD chart', text: 'A second Terraform stage, applied once the cluster exists, installs Argo CD into it with the Helm provider.' },
      { from: 'agent', to: 'config', carries: 'git fetch', text: 'One Application object points Argo CD at the config repo. From here on, Git decides what runs.' },
    ],
  },
  {
    id: 'ship',
    label: 'Ship a new version',
    steps: [
      { from: 'app', to: 'registry', carries: 'web:1.4.2', text: 'A merge to the app repo runs CI: tests pass, and it pushes the image web:1.4.2.' },
      { from: 'app', to: 'config', carries: 'tag bump PR', text: 'CI, or an image automation bot, opens a pull request that bumps the tag in the config repo: one line in values-prod.yaml or the overlay’s images list.' },
      { from: 'config', to: 'agent', carries: 'commit', text: 'The agent fetches the new commit and renders it with helm template or kustomize build.' },
      { from: 'agent', to: 'cluster', carries: 'manifests', text: 'It applies the difference. The Deployment controller rolls the pods over to 1.4.2.' },
    ],
  },
  {
    id: 'rollback',
    label: 'Roll back',
    steps: [
      { from: 'you', to: 'config', carries: 'git revert', text: 'Revert the commit that bumped the tag. The fix is a reviewed change in Git, like any other.' },
      { from: 'config', to: 'agent', carries: 'commit', text: 'The agent sees the revert as just another new commit.' },
      { from: 'agent', to: 'cluster', carries: 'manifests', text: 'It syncs the cluster back to the previous version, and Git history records who did it and why.' },
    ],
  },
  {
    id: 'look',
    label: 'Look at what’s running',
    steps: [
      { from: 'you', to: 'cluster', carries: 'watch', text: 'k9s, Lens or Headlamp read your kubeconfig and watch the API, with your permissions.' },
      { from: 'cluster', to: 'you', carries: 'logs', text: 'You spot a crash loop and read its logs. A hand edit would be drift, so the fix goes back through Git.' },
    ],
  },
]

/**
 * Where Terraform, Helm, Kustomize, Argo CD or Flux and cluster UIs sit in one delivery flow.
 * Pick a scenario and follow its steps. Lessons use it as <ToolchainMap />.
 */
export function ToolchainMap() {
  const [sc, setSc] = useState(SCENARIOS[1].id)
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(true)
  const scenario = SCENARIOS.find((s) => s.id === sc)!
  const step = scenario.steps[i]

  useEffect(() => {
    if (!playing) return
    const t = window.setTimeout(() => setI((n) => (n + 1) % scenario.steps.length), 2800)
    return () => window.clearTimeout(t)
  }, [playing, i, scenario])

  const used = new Set(scenario.steps.flatMap((s) => [s.from, s.to]))

  // Measure the two nodes of the current step so the packet can fly between their centres at any width.
  const grid = useRef<HTMLDivElement>(null)
  const [path, setPath] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const measure = () => {
      const box = el.getBoundingClientRect()
      const centre = (id: Node) => {
        const r = el.querySelector(`.node-${id}`)!.getBoundingClientRect()
        return [r.left - box.left + r.width / 2, r.top - box.top + r.height / 2]
      }
      const [x1, y1] = centre(step.from)
      const [x2, y2] = centre(step.to)
      setPath({ x1, y1, x2, y2 })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [step.from, step.to])

  return (
    <div className="dg eco eco-chain">
      <div className="dg-segment" role="group" aria-label="Scenario">
        {SCENARIOS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={sc === s.id ? 'is-on' : undefined}
            onClick={() => {
              setSc(s.id)
              setI(0)
              setPlaying(true)
            }}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="eco-chain-grid" ref={grid}>
        {NODES.map((n) => {
          const role = n.id === step.to ? 'to' : n.id === step.from ? 'from' : used.has(n.id) ? 'used' : 'idle'
          return (
            <div key={n.id} className={`eco-chain-node node-${n.id} is-${role}`}>
              <strong>{n.name}</strong>
              <small>{n.tools}</small>
              {role === 'from' && <motion.span layoutId="eco-chain-from" className="eco-chain-ring is-from" transition={{ type: 'spring', stiffness: 220, damping: 26 }} />}
              {role === 'to' && <motion.span layoutId="eco-chain-to" className="eco-chain-ring is-to" transition={{ type: 'spring', stiffness: 220, damping: 26 }} />}
            </div>
          )
        })}
        {path && (
          <motion.span
            key={`${sc}-${i}-packet`}
            className="eco-chain-packet"
            aria-hidden
            initial={{ x: path.x1, y: path.y1, opacity: 0 }}
            animate={{ x: [path.x1, path.x2], y: [path.y1, path.y2], opacity: [0, 1, 1, 0] }}
            transition={{ duration: 1.5, ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.5, opacity: { times: [0, 0.15, 0.85, 1], duration: 1.5, repeat: Infinity, repeatDelay: 0.5 } }}
          >
            {step.carries}
          </motion.span>
        )}
      </div>

      <ol className="eco-chain-steps">
        {scenario.steps.map((s, n) => (
          <li key={`${sc}-${n}`} className={n === i ? 'is-on' : n < i ? 'is-done' : undefined}>
            <button
              type="button"
              onClick={() => {
                setI(n)
                setPlaying(false)
              }}
            >
              <span>{n + 1}</span>
              {s.text}
            </button>
          </li>
        ))}
      </ol>
      <div className="dg-actions">
        <button type="button" className="is-quiet" onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>
    </div>
  )
}
