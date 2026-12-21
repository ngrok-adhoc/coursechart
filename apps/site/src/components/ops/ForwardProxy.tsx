import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Chips, Segment, useTimeout } from './ui'

type Mode = 'forward' | 'proxy'
type Target = 'pod' | 'svc' | 'api' | 'svcproxy'

interface Hop {
  id: string
  name: string
  detail: string
  /** What travels on the link into this hop. */
  link?: string
}

const PODS = ['web-7d9f-x2k4q', 'web-7d9f-p8dzm', 'web-7d9f-h4vns']

const TARGETS: Record<Mode, Target[]> = { forward: ['pod', 'svc'], proxy: ['api', 'svcproxy'] }
const TARGET_LABEL: Record<Target, string> = {
  pod: 'pod/web-7d9f-x2k4q 8080:8080',
  svc: 'svc/web 8080:80',
  api: '/api/v1/…/pods',
  svcproxy: '/api/v1/…/services/web:80/proxy/',
}

const STEP_MS = 300

/**
 * kubectl port-forward and kubectl proxy side by side: send requests and follow them hop by hop.
 * Shows that port-forward pins one pod, and that proxy is an authenticated HTTP door to the API server.
 * Lessons use it as <ForwardProxy />.
 */
export function ForwardProxy() {
  const [mode, setMode] = useState<Mode>('forward')
  const [target, setTarget] = useState<Target>('pod')
  const [step, setStep] = useState(-1)
  const [sent, setSent] = useState(0)
  const [log, setLog] = useState<{ id: number; text: string; bad?: boolean }[]>([])
  const [kubectlOut, setKubectlOut] = useState(() => listening('forward'))
  const [deleted, setDeleted] = useState(false)

  const pod = target === 'svcproxy' ? PODS[sent % PODS.length] : PODS[0]
  const hops = route(mode, target, pod)
  const broken = mode === 'forward' && deleted
  const lastHop = broken ? 3 : hops.length - 1

  useTimeout(
    () => {
      if (step < lastHop) return setStep(step + 1)
      const id = Date.now()
      if (broken) {
        setLog((l) => [...l.slice(-4), { id, text: 'curl: (7) Failed to connect to localhost port 8080: Connection refused', bad: true }])
      } else {
        setLog((l) => [...l.slice(-4), { id, text: response(target, pod) }])
        if (mode === 'forward') setKubectlOut((o) => [...o.slice(-3), 'Handling connection for 8080'])
      }
      setSent((n) => n + 1)
      setStep(-1)
    },
    step >= 0 ? (step === lastHop ? STEP_MS * 1.6 : STEP_MS) : null,
    [step],
  )

  const start = (m: Mode, t: Target) => {
    setMode(m)
    setTarget(t)
    setStep(-1)
    setSent(0)
    setLog([])
    setDeleted(false)
    setKubectlOut(listening(m))
  }

  const kill = () => {
    setDeleted(true)
    setKubectlOut((o) => [...o, 'error: lost connection to pod'])
  }

  const command = mode === 'forward' ? `kubectl port-forward ${TARGET_LABEL[target]}` : 'kubectl proxy'
  const curl = mode === 'forward' ? 'curl localhost:8080/' : target === 'api' ? 'curl localhost:8001/api/v1/namespaces/default/pods' : 'curl localhost:8001/api/v1/namespaces/default/services/web:80/proxy/'

  return (
    <div className="dg ops ops-fwd">
      <div className="dg-controls">
        <Segment label="TOOL" value={mode} options={['forward', 'proxy'] as const} onChange={(m) => start(m, TARGETS[m][0])} format={(m) => (m === 'forward' ? 'port-forward' : 'proxy')} />
      </div>
      <Chips label="Target" value={target} options={TARGETS[mode]} onChange={(t) => start(mode, t)} format={(t) => TARGET_LABEL[t]} />

      <div className="ops-fwd-terms">
        <div className="ops-term">
          <div className="ops-caption">Terminal 1</div>
          <pre>
            <span className="ops-dollar">$</span> {command}
            {'\n'}
            {kubectlOut.map((l, i) => (
              <span key={i} className={l.startsWith('error') ? 'ops-err' : 'ops-muted'}>
                {l}
                {'\n'}
              </span>
            ))}
            {!broken && <span className="ops-cursor">▌</span>}
          </pre>
        </div>
        <div className="ops-term">
          <div className="ops-caption">Terminal 2</div>
          <pre>
            <span className="ops-dollar">$</span> {curl}
            {'\n'}
            <AnimatePresence initial={false}>
              {log.map((l) => (
                <motion.span key={l.id} className={l.bad ? 'ops-err' : undefined} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
                  {l.text}
                  {'\n'}
                </motion.span>
              ))}
            </AnimatePresence>
          </pre>
        </div>
      </div>

      <ol className="ops-hops">
        {hops.map((h, i) => {
          const dead = broken && i >= 3
          const active = step === i
          const passed = step > i
          return (
            <li key={h.id} className={`ops-hop-row${active ? ' is-active' : ''}${passed ? ' is-passed' : ''}${dead ? ' is-dead' : ''}`}>
              {h.link && <div className="ops-hop-link">{h.link}</div>}
              <div className="ops-hop-box">
                <span className="ops-hop-dot">{active && <motion.span layoutId="ops-fwd-packet" className="ops-packet" transition={{ type: 'spring', stiffness: 300, damping: 28 }} />}</span>
                <span className="ops-hop-text">
                  <strong>{h.name}</strong>
                  <span>{h.detail}</span>
                </span>
                {h.id === 'pods' && (
                  <span className="ops-hop-pods">
                    {PODS.map((p) => (
                      <i key={p} className={p === pod ? (dead ? 'is-dead' : 'is-on') : undefined}>
                        {p.slice(-5)}
                      </i>
                    ))}
                  </span>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      <div className="dg-controls">
        <div className="ops-buttons ops-buttons-start">
          <button type="button" className="ops-btn" disabled={step >= 0} onClick={() => setStep(0)}>
            Send a request
          </button>
          {mode === 'forward' && (
            <button type="button" className={`ops-btn ${broken ? 'is-quiet' : 'is-bad'}`} disabled={step >= 0} onClick={() => (broken ? start(mode, target) : kill())}>
              {broken ? 'Start port-forward again' : 'Delete web-7d9f-x2k4q'}
            </button>
          )}
        </div>
      </div>

      <p className="dg-note">{note(mode, target, broken)}</p>
    </div>
  )
}

function listening(m: Mode) {
  return m === 'forward' ? ['Forwarding from 127.0.0.1:8080 -> 8080', 'Forwarding from [::1]:8080 -> 8080'] : ['Starting to serve on 127.0.0.1:8001']
}

function route(mode: Mode, target: Target, pod: string): Hop[] {
  const you: Hop = { id: 'curl', name: 'Your laptop', detail: mode === 'forward' ? 'curl connects to localhost:8080' : 'curl connects to localhost:8001' }
  if (mode === 'forward') {
    return [
      you,
      { id: 'kubectl', name: 'kubectl port-forward', detail: 'listening on 127.0.0.1:8080', link: 'plain TCP on your machine' },
      { id: 'api', name: 'API server', detail: 'checks you may create pods/portforward', link: 'one stream over HTTPS, with your credentials' },
      { id: 'kubelet', name: 'kubelet on node-b', detail: 'opens a connection inside the pod', link: 'the API server relays the stream' },
      {
        id: 'pods',
        name: target === 'svc' ? 'Pod behind svc/web, chosen once' : 'pod/web-7d9f-x2k4q',
        detail: target === 'svc' ? 'port 80 resolved to targetPort 8080 at start' : 'port 8080 in the pod’s network namespace',
        link: 'TCP to localhost inside the pod',
      },
    ]
  }
  const proxy: Hop = { id: 'kubectl', name: 'kubectl proxy', detail: 'listening on 127.0.0.1:8001', link: 'plain HTTP on your machine' }
  const api: Hop = { id: 'api', name: 'API server', detail: target === 'api' ? 'checks you may list pods' : 'checks you may get services/proxy', link: 'HTTPS, with your credentials added' }
  if (target === 'api') return [you, proxy, api, { id: 'etcd', name: 'etcd', detail: 'the pod list, as JSON', link: 'a normal API read' }]
  return [
    you,
    proxy,
    api,
    { id: 'svc', name: 'Service web:80', detail: 'picks a ready endpoint for each request', link: 'the API server proxies HTTP itself' },
    { id: 'pods', name: `pod/${pod}`, detail: 'port 8080', link: 'HTTP to the pod IP' },
  ]
}

function response(target: Target, pod: string) {
  switch (target) {
    case 'api':
      return '{"kind":"PodList","apiVersion":"v1","items":[{"metadata":{"name":"web-7d9f-x2k4q",…'
    case 'svcproxy':
      return `hello from ${pod}`
    default:
      return 'hello from web-7d9f-x2k4q'
  }
}

function note(mode: Mode, target: Target, broken: boolean) {
  if (broken) return 'port-forward is tied to one pod. When it goes, the forward dies with it, even if the Deployment has already replaced it. Start it again to pick a new pod.'
  if (mode === 'forward')
    return target === 'svc'
      ? 'svc/web looks like it reaches the Service, but kubectl picks one pod behind it when it starts and forwards to that pod only. Every request lands on x2k4q. No load balancing, no kube-proxy.'
      : 'Any TCP protocol works: HTTP, a database, gRPC. UDP doesn’t. Nothing in the cluster is exposed: the only listener is on your laptop’s loopback address.'
  return target === 'api'
    ? 'kubectl proxy is a door to the API server itself. Anything that can reach localhost:8001 acts as you, so it only listens on 127.0.0.1 and only accepts localhost as the Host by default.'
    : 'Through the API server’s own proxy you reach a Service by URL, and it load-balances: each request can land on a different pod. It only speaks HTTP, and apps that build absolute URLs can break behind the long path.'
}
