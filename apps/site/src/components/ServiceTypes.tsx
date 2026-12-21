import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { edgePath, useAnchors } from './serviceAnchors'

type Type = 'ClusterIP' | 'NodePort' | 'LoadBalancer'
type From = 'inside' | 'outside'

interface Hop {
  /** The anchor the packet flies to. */
  at: string
  /** Its destination address after this hop. */
  dst: string
  text: string
  tone?: 'good' | 'bad'
}

const TYPES: { id: Type; adds: string }[] = [
  { id: 'ClusterIP', adds: 'A virtual IP that works inside the cluster' },
  { id: 'NodePort', adds: 'Plus port 31080 open on every node' },
  { id: 'LoadBalancer', adds: 'Plus a cloud load balancer in front of the nodes' },
]

const LAYERS = ['cluster IP', 'node port', 'load balancer']

const NODES = [
  { id: 'a', name: 'node-a', ip: '192.168.0.11', pod: '10.244.1.7' },
  { id: 'b', name: 'node-b', ip: '192.168.0.12', pod: '10.244.2.9' },
]

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

function route(type: Type, from: From): Hop[] {
  const pod = pick(NODES)
  const toPod = (via: string): Hop => ({
    at: `pod-${pod.id}`,
    dst: `${pod.pod}:8080`,
    text: `kube-proxy rules on ${via} rewrite the destination to a ready pod, here on ${pod.name}.`,
    tone: 'good',
  })
  if (from === 'inside') {
    return [
      { at: 'frontend', dst: '10.96.0.42:80', text: 'frontend connects to web, which DNS resolved to the cluster IP.' },
      { at: 'vip', dst: '10.96.0.42:80', text: 'No machine owns 10.96.0.42. Rules that kube-proxy wrote on frontend’s own node catch the packet.' },
      toPod('node-a'),
    ]
  }
  const start: Hop = { at: 'laptop', dst: type === 'LoadBalancer' ? '203.0.113.10:80' : type === 'NodePort' ? '192.168.0.11:31080' : '10.96.0.42:80', text: 'A request leaves your laptop, outside the cluster.' }
  if (type === 'ClusterIP') {
    return [start, { at: 'edge', dst: '10.96.0.42:80', text: 'Nothing outside the cluster routes to 10.96.0.42. The request never arrives.', tone: 'bad' }]
  }
  if (type === 'NodePort') {
    return [start, { at: 'np-a', dst: '192.168.0.11:31080', text: 'node-a listens on 31080 for this Service, like every node does.' }, toPod('node-a')]
  }
  const node = pick(NODES)
  return [
    start,
    { at: 'lb', dst: '203.0.113.10:80', text: 'The cloud load balancer owns the external IP and picks a healthy node.' },
    { at: `np-${node.id}`, dst: `${node.ip}:31080`, text: `It forwards to ${node.name} on the Service’s node port.` },
    toPod(node.name),
  ]
}

/**
 * The three Service types as nested layers, with a packet that shows each hop and how its destination is rewritten.
 * Lessons use it as <ServiceTypes />.
 */
export function ServiceTypes() {
  const [type, setType] = useState<Type>('ClusterIP')
  const [trip, setTrip] = useState<{ id: number; hops: Hop[]; at: number } | null>(null)
  const tripId = useRef(0)
  const timer = useRef(0)
  const { stage, anchor, anchors } = useAnchors(type)
  const level = TYPES.findIndex((t) => t.id === type)

  useEffect(() => () => clearTimeout(timer.current), [])

  // The first hop has no flight to wait for, so step on from it after a beat.
  const tripStarted = trip?.at === 0 ? trip.id : null
  useEffect(() => {
    if (tripStarted !== null) advance()
  }, [tripStarted])

  const send = (from: From) => {
    clearTimeout(timer.current)
    setTrip({ id: ++tripId.current, hops: route(type, from), at: 0 })
  }

  const choose = (t: Type) => {
    clearTimeout(timer.current)
    setTrip(null)
    setType(t)
  }

  const advance = () => {
    timer.current = window.setTimeout(() => setTrip((t) => (t && t.at < t.hops.length - 1 ? { ...t, at: t.at + 1 } : t)), 420)
  }

  const hop = trip?.hops[trip.at]
  const point = hop && anchors[hop.at]
  const failed = hop?.tone === 'bad'
  const done = !!trip && trip.at === trip.hops.length - 1
  const visited = new Set(trip?.hops.slice(0, trip.at + 1).map((h) => h.at))
  const wire = (a: string, b: string, on: boolean, bad = false) => (
    <path d={edgePath(anchors[a], anchors[b])} className={`sv-wire ${bad ? 'is-bad' : on ? 'is-on' : 'is-off'}`} />
  )
  const trail = trip?.hops.slice(0, trip.at + 1) ?? []

  return (
    <div className="dg sv">
      <div className="dg-tabs" role="tablist" aria-label="Service type">
        {TYPES.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === type} className={t.id === type ? 'is-on' : undefined} onClick={() => choose(t.id)}>
            {t.id}
          </button>
        ))}
      </div>

      <div className="st-layers" aria-label={TYPES[level].adds}>
        {LAYERS.map((l, i) => (
          <span key={l} className={`st-layer${i <= level ? ' is-on' : ''}`}>
            {l}
          </span>
        ))}
        <span className="st-adds">{TYPES[level].adds}</span>
      </div>

      <div className="sv-stage st-stage" ref={stage}>
        <svg className="sv-wires" aria-hidden>
          {trail.map((h, i) => (i === 0 ? null : <g key={`${trip!.id}-${i}`}>{wire(trail[i - 1].at, h.at, true, h.tone === 'bad')}</g>))}
        </svg>

        <div className="st-outside">
          <div className="st-region-label">outside the cluster</div>
          <div className="st-row">
            <div className={`sv-card st-small${visited.has('laptop') ? ' is-lit' : ''}`} ref={anchor('laptop')}>
              <div className="sv-kicker">client</div>
              <div className="st-name">your laptop</div>
              <code className="sv-call">198.51.100.7</code>
            </div>
            <AnimatePresence mode="popLayout">
              {type === 'LoadBalancer' ? (
                <motion.div
                  key="lb"
                  className={`sv-card st-small st-lb${visited.has('lb') ? ' is-lit' : ''}`}
                  ref={anchor('lb')}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                >
                  <div className="sv-kicker">cloud load balancer</div>
                  <div className="st-name">203.0.113.10:80</div>
                  <code className="sv-call">EXTERNAL-IP</code>
                </motion.div>
              ) : (
                <motion.div key="none" className="st-ghost" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  no external load balancer
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className={`st-cluster${failed ? ' is-blocked' : ''}`}>
          <div className="st-region-label" ref={anchor('edge')}>
            cluster
          </div>
          <div className="st-nodes">
            {NODES.map((n) => (
              <div key={n.id} className="st-node">
                <div className="dg-node-head">
                  <span>{n.name}</span>
                  <span>{n.ip}</span>
                </div>
                <div className={`st-np${type === 'ClusterIP' ? ' is-closed' : ''}${visited.has(`np-${n.id}`) ? ' is-lit' : ''}`} ref={anchor(`np-${n.id}`)}>
                  {type === 'ClusterIP' ? 'no node port' : ':31080 → web'}
                </div>
                <div className={`st-pod${visited.has(`pod-${n.id}`) ? ' is-hit' : ''}`} ref={anchor(`pod-${n.id}`)}>
                  <span>web</span>
                  <code>{n.pod}:8080</code>
                </div>
              </div>
            ))}
          </div>
          <div className={`st-vip${visited.has('vip') ? ' is-lit' : ''}`} ref={anchor('vip')}>
            <span>Service web</span>
            <code>10.96.0.42:80</code>
            <small>a virtual IP: kube-proxy rules on every node catch it</small>
          </div>
          <div className={`st-pod st-frontend${visited.has('frontend') ? ' is-lit' : ''}`} ref={anchor('frontend')}>
            <span>frontend</span>
            <code>a pod on node-a · 10.244.1.4</code>
          </div>
        </div>

        {trip && point && (
          <motion.div
            key={trip.id}
            className="st-packet"
            initial={false}
            animate={{ x: point.x, y: point.y }}
            transition={{ duration: trip.at === 0 ? 0 : 0.7, ease: [0.45, 0, 0.2, 1] }}
            onAnimationComplete={() => trip.at > 0 && !done && advance()}
          >
            <span className={`sv-packet${failed ? ' is-bad' : done ? ' is-good' : ''}`} />
            <span className={`st-dst${failed ? ' is-bad' : done ? ' is-done' : ''}`}>dst {hop!.dst}</span>
          </motion.div>
        )}
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => send('inside')}>
          Send from frontend <small>inside</small>
        </button>
        <button type="button" onClick={() => send('outside')}>
          Send from laptop <small>outside</small>
        </button>
      </div>

      <ol className="st-log" aria-live="polite">
        {trail.map((h, i) => (
          <motion.li key={`${trip!.id}-${i}`} className={h.tone ? `is-${h.tone}` : undefined} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            <code>{h.dst}</code>
            <span>{h.text}</span>
          </motion.li>
        ))}
        {!trip && <li className="st-empty">Send a request to follow it hop by hop.</li>}
      </ol>

      <div className="sv-slice">
        <div className="dg-caption">kubectl get service web</div>
        <table>
          <thead>
            <tr>
              <th>NAME</th>
              <th>TYPE</th>
              <th>CLUSTER-IP</th>
              <th>EXTERNAL-IP</th>
              <th>PORT(S)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>web</td>
              <td>{type}</td>
              <td>10.96.0.42</td>
              <td>{type === 'LoadBalancer' ? '203.0.113.10' : '<none>'}</td>
              <td>{type === 'ClusterIP' ? '80/TCP' : '80:31080/TCP'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
