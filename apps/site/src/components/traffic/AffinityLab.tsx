import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import { useInterval } from '../workloads/ui'

type Mode = 'None' | 'ClientIP' | 'Cookie'
type Path = 'direct' | 'ingress'

const PODS = ['web-a', 'web-b', 'web-c'] as const
type Pod = (typeof PODS)[number]

const CLIENTS = [
  { id: 'ana', ip: '198.51.100.4', where: 'home' },
  { id: 'ben', ip: '203.0.113.9', where: 'office NAT' },
  { id: 'cy', ip: '203.0.113.9', where: 'office NAT' },
] as const
type Client = (typeof CLIENTS)[number]['id']

const INGRESS_IP = '10.244.1.4'
const HISTORY = 8

interface Hit {
  n: number
  pod: Pod
}

const YAML: Record<Mode, React.ReactNode> = {
  None: (
    <>
      <span className="k">sessionAffinity</span>: None <span className="c"># the default</span>
    </>
  ),
  ClientIP: (
    <>
      <span className="k">sessionAffinity</span>: <span className="hl">ClientIP</span>
      {'\n'}
      <span className="k">sessionAffinityConfig</span>:{'\n'}
      {'  '}
      <span className="k">clientIP</span>:{'\n'}
      {'    '}
      <span className="k">timeoutSeconds</span>: <span className="n">10800</span> <span className="c"># 3h</span>
    </>
  ),
  Cookie: (
    <>
      <span className="c"># on a gateway's XBackend, not the Service</span>
      {'\n'}
      <span className="k">sessionPersistence</span>:{'\n'}
      {'  '}
      <span className="k">type</span>: <span className="hl">Cookie</span>
      {'\n'}
      {'  '}
      <span className="k">cookie</span>:{'\n'}
      {'    '}
      <span className="k">name</span>: web-session
    </>
  ),
}

/**
 * Three clients, two of them behind one office NAT, send requests to three web pods. Switch between no affinity,
 * ClientIP affinity on the Service and a cookie at the ingress, send traffic directly or through an ingress, and delete a
 * pod to see who gets re-pinned. Lessons use it as <AffinityLab />.
 */
export function AffinityLab() {
  const [mode, setMode] = useState<Mode>('ClientIP')
  const [path, setPath] = useState<Path>('direct')
  const [down, setDown] = useState(false)
  const [playing, setPlaying] = useState(true)
  const [hits, setHits] = useState<Record<Client, Hit[]>>({
    ana: [],
    ben: [],
    cy: [],
  })
  const pins = useRef(new Map<string, Pod>())
  const turn = useRef(0)
  const viaIngress = mode === 'Cookie' || path === 'ingress'

  const seenAs = (c: (typeof CLIENTS)[number]) => (viaIngress ? INGRESS_IP : c.ip)
  const live = PODS.filter((p) => !(down && p === 'web-b'))
  const random = () => live[Math.floor(Math.random() * live.length)]

  const send = () => {
    const client = CLIENTS[turn.current++ % CLIENTS.length]
    let pod: Pod
    if (mode === 'None') pod = random()
    else {
      const key = mode === 'Cookie' ? `cookie:${client.id}` : `ip:${seenAs(client)}`
      const pinned = pins.current.get(key)
      pod = pinned && live.includes(pinned) ? pinned : random()
      pins.current.set(key, pod)
    }
    setHits((h) => ({
      ...h,
      [client.id]: [...h[client.id], { n: turn.current, pod }].slice(-HISTORY),
    }))
  }
  useInterval(send, playing ? 450 : null)

  const reset = () => {
    pins.current.clear()
    setHits({ ana: [], ben: [], cy: [] })
  }
  const change = (fn: () => void) => {
    fn()
    reset()
  }

  const load = Object.fromEntries(PODS.map((p) => [p, 0])) as Record<Pod, number>
  Object.values(hits).forEach((list) => list.forEach((h) => (load[h.pod] += 1)))
  const total = Object.values(load).reduce((a, b) => a + b, 0) || 1

  const note =
    mode === 'None'
      ? 'kube-proxy picks a pod for every new connection, so each client lands all over the place.'
      : mode === 'Cookie'
        ? 'The ingress sets a cookie naming a pod and reads it back on every request, so each browser keeps its own pod, even Ben and Cy behind one NAT.'
        : viaIngress
          ? `Every request reaches the Service from the ingress controller’s pod, ${INGRESS_IP}. To ClientIP affinity that is one client, so all three users share one pod.`
          : 'Ben and Cy share the office’s public address, so the Service sees one client and pins both of them to the same pod.'

  return (
    <div className="dg tr af">
      <div className="af-controls">
        <div className="dg-field">
          <span>sticky by</span>
          <span className="dg-segment" role="radiogroup" aria-label="Session affinity">
            {(['None', 'ClientIP', 'Cookie'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                className={mode === m ? 'is-on' : undefined}
                onClick={() => change(() => setMode(m))}
              >
                {m}
              </button>
            ))}
          </span>
        </div>
        <div className="dg-field">
          <span>clients reach the Service</span>
          <span className="dg-segment" role="radiogroup" aria-label="How clients reach the Service">
            {(
              [
                ['direct', 'own IP'],
                ['ingress', 'via an ingress'],
              ] as const
            ).map(([p, label]) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={(viaIngress ? 'ingress' : 'direct') === p}
                className={(viaIngress ? 'ingress' : 'direct') === p ? 'is-on' : undefined}
                disabled={mode === 'Cookie'}
                onClick={() => change(() => setPath(p))}
              >
                {label}
              </button>
            ))}
          </span>
        </div>
      </div>

      <div className="af-main">
        <div className="af-clients">
          {CLIENTS.map((c) => (
            <div key={c.id} className="af-client">
              <div className="af-who">
                <b>{c.id}</b>
                <small>{c.where}</small>
              </div>
              <div className="af-seen">
                <span className="tr-kicker">Service sees</span>
                <code className={viaIngress ? 'tr-muted' : undefined}>{mode === 'Cookie' ? 'cookie' : seenAs(c)}</code>
              </div>
              <ol className="af-hits" aria-label={`Pods that served ${c.id}`}>
                <AnimatePresence initial={false}>
                  {hits[c.id].map((h) => (
                    <motion.li
                      key={h.n}
                      layout
                      className={`af-hit is-${h.pod}`}
                      initial={{ opacity: 0, scale: 0.4 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.4 }}
                      transition={{ duration: 0.25 }}
                      title={h.pod}
                    >
                      {h.pod.slice(-1)}
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
            </div>
          ))}
        </div>

        <div className="af-pods">
          {PODS.map((p) => {
            const gone = down && p === 'web-b'
            return (
              <div key={p} className={`af-pod is-${p}${gone ? ' is-gone' : ''}`}>
                <span className="af-pod-name">{p}</span>
                <div className="af-bar">
                  <motion.i animate={{ width: `${(load[p] / total) * 100}%` }} transition={{ type: 'spring', stiffness: 200, damping: 26 }} />
                </div>
                <small>{gone ? 'deleted' : `${Math.round((load[p] / total) * 100)}% of recent requests`}</small>
              </div>
            )
          })}
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" className={down ? undefined : 'is-bad'} onClick={() => setDown((d) => !d)}>
          {down ? 'Bring web-b back' : 'Delete web-b'}
        </button>
        <button type="button" className="is-quiet" onClick={() => setPlaying((p) => !p)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <div className="af-out">
        <p className="tr-panel af-note" aria-live="polite">
          {note}
          {down && mode !== 'None' && ' Anyone pinned to web-b moves to another pod and loses whatever web-b kept in memory for them.'}
        </p>
        <pre className="tr-code af-yaml">{YAML[mode]}</pre>
      </div>
    </div>
  )
}
