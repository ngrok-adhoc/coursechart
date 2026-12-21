import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { edgePath, useAnchors } from './serviceAnchors'

type State = 'starting' | 'ready' | 'unready' | 'terminating'
type NodeName = 'node-a' | 'node-b'

interface Pod {
  id: number
  name: string
  ip: string
  node: NodeName
  state: State
  hits: number
}

interface Packet {
  id: number
  pod: number | null
}

const SUFFIXES = ['x2k4q', 'p8dzm', 'lq6tw', '9hvrn', 'b7cfe', 'm3wza', 'r5ntj', 'k2vgs', 'h8qpl', 'd4xyc', 'f6smw', 't9jhb']
const SELECTORS = ['app: web', 'app: api'] as const
const SERVICE_IP = '10.96.0.42'
const SEND_MS = 650
const FLIGHT_S = 0.95

function makePod(n: number): Pod {
  const node: NodeName = n % 2 === 0 ? 'node-a' : 'node-b'
  return {
    id: n,
    name: `web-6c9f-${SUFFIXES[n % SUFFIXES.length]}`,
    ip: `10.244.${node === 'node-a' ? 1 : 2}.${7 + ((n * 37) % 200)}`,
    node,
    state: 'starting',
    hits: 0,
  }
}

const conditions: Record<State, { ready: boolean; serving: boolean; terminating: boolean; status: string }> = {
  starting: { ready: false, serving: false, terminating: false, status: 'ContainerCreating' },
  ready: { ready: true, serving: true, terminating: false, status: 'Running' },
  unready: { ready: false, serving: false, terminating: false, status: 'Running 0/1' },
  terminating: { ready: false, serving: true, terminating: true, status: 'Terminating' },
}

/**
 * A Service in front of a Deployment's pods, with live traffic. Scale, delete pods, fail readiness probes or break
 * the selector, and watch the EndpointSlice and the traffic follow. Lessons use it as <ServiceTraffic />.
 */
export function ServiceTraffic() {
  const [pods, setPods] = useState<Pod[]>(() => [0, 1, 2].map((n) => ({ ...makePod(n), state: 'ready' as State })))
  const [replicas, setReplicas] = useState(3)
  const [selector, setSelector] = useState<(typeof SELECTORS)[number]>('app: web')
  const [packets, setPackets] = useState<Packet[]>([])
  const [playing, setPlaying] = useState(true)
  const [refused, setRefused] = useState(0)
  const [note, setNote] = useState('Requests to web spread across every ready pod. Change something and watch the EndpointSlice.')
  const nextPod = useRef(3)
  const nextPacket = useRef(0)
  const timers = useRef<number[]>([])
  const live = useRef({ pods, selector })
  live.current = { pods, selector }

  const matches = selector === 'app: web'
  const layoutKey = pods.map((p) => `${p.id}${p.state}`).join() + selector
  const { stage, anchor, anchors } = useAnchors(layoutKey)

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms))
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const update = (id: number, change: Partial<Pod>) => setPods((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)))

  const start = () => {
    const pod = makePod(nextPod.current++)
    setPods((list) => [...list, pod])
    later(() => update(pod.id, { state: 'ready' }), 2200)
    return pod
  }

  const terminate = (id: number) => {
    update(id, { state: 'terminating' })
    later(() => setPods((list) => list.filter((p) => p.id !== id)), 1800)
  }

  const scale = (delta: number) => {
    const target = Math.max(1, Math.min(5, replicas + delta))
    if (target === replicas) return
    setReplicas(target)
    if (delta > 0) {
      const pod = start()
      setNote(`Scaled to ${target}. ${pod.name} gets an IP right away, but it joins the endpoints as ready only once its readiness probe passes.`)
    } else {
      const victim = [...pods].reverse().find((p) => p.state !== 'terminating')
      if (victim) terminate(victim.id)
      setNote(`Scaled to ${target}. The terminating pod is marked terminating in the EndpointSlice, so new connections stop going to it.`)
    }
  }

  const remove = (pod: Pod) => {
    terminate(pod.id)
    const fresh = start()
    setNote(`Deleted ${pod.name}. The Deployment made ${fresh.name} at ${fresh.ip}, a new IP. Clients still use ${SERVICE_IP} and never notice.`)
  }

  const toggleProbe = (pod: Pod) => {
    if (pod.state === 'ready') {
      update(pod.id, { state: 'unready' })
      setNote(`${pod.name} failed its readiness probe. It keeps running, but the Service stops sending it traffic.`)
    } else if (pod.state === 'unready') {
      update(pod.id, { state: 'ready' })
      setNote(`${pod.name} passes its probe again and is back in rotation.`)
    }
  }

  const pickSelector = (s: (typeof SELECTORS)[number]) => {
    setSelector(s)
    setNote(
      s === 'app: web'
        ? 'The selector matches the pods again, so the EndpointSlice fills back up.'
        : 'No pod has the label app: api. The Service still exists and keeps its IP, but with no endpoints every connection is refused.',
    )
  }

  const reset = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    nextPod.current = 3
    setPods([0, 1, 2].map((n) => ({ ...makePod(n), state: 'ready' as State })))
    setReplicas(3)
    setSelector('app: web')
    setRefused(0)
    setPackets([])
    setNote('Requests to web spread across every ready pod. Change something and watch the EndpointSlice.')
  }

  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => {
      const { pods, selector } = live.current
      const ready = selector === 'app: web' ? pods.filter((p) => p.state === 'ready') : []
      const pod = ready.length ? ready[Math.floor(Math.random() * ready.length)].id : null
      setPackets((list) => [...list.slice(-8), { id: nextPacket.current++, pod }])
    }, SEND_MS)
    return () => clearInterval(id)
  }, [playing])

  const arrive = (packet: Packet) => {
    setPackets((list) => list.filter((p) => p.id !== packet.id))
    if (packet.pod === null) setRefused((n) => n + 1)
    else setPods((list) => list.map((p) => (p.id === packet.pod ? { ...p, hits: p.hits + 1 } : p)))
  }

  const endpoints = matches ? pods : []
  const total = pods.reduce((n, p) => n + p.hits, 0) || 1
  const client = anchors.client
  const service = anchors.service

  return (
    <div className="dg sv">
      <div className="dg-controls">
        <label className="dg-field">
          <span>replicas</span>
          <span className="sv-stepper">
            <button type="button" aria-label="Scale down" onClick={() => scale(-1)} disabled={replicas <= 1}>
              −
            </button>
            <output>{replicas}</output>
            <button type="button" aria-label="Scale up" onClick={() => scale(1)} disabled={replicas >= 5}>
              +
            </button>
          </span>
        </label>
        <label className="dg-field">
          <span>selector</span>
          <span className="dg-segment" role="radiogroup" aria-label="Service selector">
            {SELECTORS.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={s === selector} className={s === selector ? 'is-on' : undefined} onClick={() => pickSelector(s)}>
                {s}
              </button>
            ))}
          </span>
        </label>
      </div>

      <div className="sv-stage" ref={stage}>
        <svg className="sv-wires" aria-hidden>
          <path d={edgePath(client, service)} className="sv-wire is-live" />
          {endpoints.map((p) => (
            <motion.path
              key={p.id}
              d={edgePath(service, anchors[`pod-${p.id}`])}
              className={`sv-wire is-${p.state}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
          ))}
        </svg>

        <div className="sv-flow">
          <div className="sv-card sv-client" ref={anchor('client')}>
            <div className="sv-kicker">client pod</div>
            <div className="sv-title">frontend</div>
            <code className="sv-call">GET http://web</code>
          </div>

          <div className={`sv-card sv-service${endpoints.some((p) => p.state === 'ready') ? '' : ' is-empty'}`} ref={anchor('service')}>
            <div className="sv-kicker">service</div>
            <div className="sv-title">web</div>
            <dl className="sv-facts">
              <dt>IP</dt>
              <dd>{SERVICE_IP}</dd>
              <dt>selector</dt>
              <dd className={matches ? undefined : 'is-bad'}>{selector}</dd>
            </dl>
            <AnimatePresence>
              {refused > 0 && (
                <motion.div className="sv-refused" key={refused} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  {refused} refused
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="sv-pods">
            <AnimatePresence mode="popLayout">
              {pods.map((p) => {
                const c = conditions[p.state]
                return (
                  <motion.div
                    layout
                    key={p.id}
                    ref={anchor(`pod-${p.id}`)}
                    className={`sv-pod is-${p.state}${matches ? '' : ' is-unmatched'}`}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.7, filter: 'grayscale(1)' }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <div className="sv-pod-head">
                      <span className="sv-pod-name">{p.name.slice(9)}</span>
                      <span className="sv-pod-node">{p.node}</span>
                    </div>
                    <div className="sv-pod-ip">{p.ip}</div>
                    <div className="sv-pod-status">{c.status}</div>
                    <div className="sv-share" aria-label={`${p.hits} requests`}>
                      <motion.span animate={{ width: `${(p.hits / total) * 100}%` }} />
                      <small>{p.hits}</small>
                    </div>
                    <div className="sv-pod-actions">
                      <button
                        type="button"
                        disabled={p.state !== 'ready' && p.state !== 'unready'}
                        onClick={() => toggleProbe(p)}
                        aria-pressed={p.state === 'unready'}
                        title="Fail or fix this pod's readiness probe"
                      >
                        {p.state === 'unready' ? 'fix probe' : 'fail probe'}
                      </button>
                      <button type="button" disabled={p.state === 'terminating'} onClick={() => remove(p)} title="Delete this pod">
                        delete
                      </button>
                    </div>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </div>
        </div>

        {client &&
          service &&
          packets.map((packet) => {
            const pod = packet.pod === null ? undefined : anchors[`pod-${packet.pod}`]
            const xs = pod ? [client.x, service.x, pod.x] : [client.x, service.x, service.x]
            const ys = pod ? [client.y, service.y, pod.y] : [client.y, service.y, service.y]
            return (
              <motion.span
                key={packet.id}
                className={`sv-packet${pod ? '' : ' is-refused'}`}
                initial={{ x: client.x, y: client.y, opacity: 0.3, scale: 0.7 }}
                animate={{ x: xs, y: ys, opacity: pod ? [0.3, 1, 1] : [0.3, 1, 0], scale: pod ? [0.7, 1, 1] : [0.7, 1, 2.6] }}
                transition={{ duration: FLIGHT_S, ease: 'easeInOut', times: [0, 0.45, 1] }}
                onAnimationComplete={() => arrive(packet)}
              />
            )
          })}
      </div>

      <div className="sv-slice" aria-live="polite">
        <div className="dg-caption">
          EndpointSlice <span className="sv-dim">web-7xk2p · kubernetes.io/service-name: web</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>address</th>
              <th className="sv-hide-narrow">node</th>
              <th>conditions</th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {endpoints.map((p) => {
                const c = conditions[p.state]
                return (
                  <motion.tr key={p.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <td>{p.ip}:8080</td>
                    <td className="sv-hide-narrow">{p.node}</td>
                    <td className="sv-conds">
                      <span className={c.ready ? 'is-good' : 'is-off'}>ready</span>
                      <span className={c.serving ? 'is-good' : 'is-off'}>serving</span>
                      {c.terminating && <span className="is-warn">terminating</span>}
                    </td>
                  </motion.tr>
                )
              })}
            </AnimatePresence>
            {!endpoints.length && (
              <tr>
                <td colSpan={3} className="sv-empty-row">
                  No endpoints: no pod matches {selector}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="dg-note">{note}</p>

      <div className="dg-actions">
        <button type="button" onClick={() => setPlaying((p) => !p)}>
          {playing ? 'Pause traffic' : 'Resume traffic'}
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>
    </div>
  )
}
