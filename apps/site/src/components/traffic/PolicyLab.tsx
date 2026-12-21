import { motion } from 'motion/react'
import { useState } from 'react'
import { useAnchors, type Anchor } from '../serviceAnchors'

type PodId = 'frontend' | 'api' | 'db' | 'prometheus' | 'coredns' | 'payments'
type Direction = 'Ingress' | 'Egress'

interface Pod {
  id: PodId
  ns: 'shop' | 'monitoring' | 'kube-system' | 'internet'
  label: string
}

const PODS: Record<PodId, Pod> = {
  frontend: { id: 'frontend', ns: 'shop', label: 'app: frontend' },
  api: { id: 'api', ns: 'shop', label: 'app: api' },
  db: { id: 'db', ns: 'shop', label: 'app: db' },
  prometheus: { id: 'prometheus', ns: 'monitoring', label: 'app: prometheus' },
  coredns: { id: 'coredns', ns: 'kube-system', label: 'k8s-app: kube-dns' },
  payments: { id: 'payments', ns: 'internet', label: '203.0.113.50' },
}

interface Conn {
  id: string
  from: PodId
  to: PodId
  port: string
  why: string
}

const CONNS: Conn[] = [
  { id: 'fe-api', from: 'frontend', to: 'api', port: '8080/TCP', why: 'the shop’s pages call the API' },
  { id: 'api-db', from: 'api', to: 'db', port: '5432/TCP', why: 'the API reads orders' },
  { id: 'fe-db', from: 'frontend', to: 'db', port: '5432/TCP', why: 'should never happen' },
  { id: 'prom-api', from: 'prometheus', to: 'api', port: '9090/TCP', why: 'metrics scraping' },
  { id: 'api-dns', from: 'api', to: 'coredns', port: '53/UDP', why: 'looking up any name' },
  { id: 'api-pay', from: 'api', to: 'payments', port: '443/TCP', why: 'charging a card' },
]

interface Policy {
  id: string
  summary: string
  selects: (p: Pod) => boolean
  types: Direction[]
  /** Whether one of the policy's rules allows this peer and port, for the direction asked. */
  allows: (dir: Direction, peer: Pod, port: string) => boolean
  yaml: string
}

const inShop = (p: Pod) => p.ns === 'shop'
const app = (name: string) => (p: Pod) => inShop(p) && p.id === name

const POLICIES: Policy[] = [
  {
    id: 'default-deny-ingress',
    summary: 'every shop pod: no ingress',
    selects: inShop,
    types: ['Ingress'],
    allows: () => false,
    yaml: `spec:\n  podSelector: {}\n  policyTypes:\n  - Ingress`,
  },
  {
    id: 'frontend-to-api',
    summary: 'api: from frontend on 8080',
    selects: app('api'),
    types: ['Ingress'],
    allows: (dir, peer, port) => dir === 'Ingress' && inShop(peer) && peer.id === 'frontend' && port === '8080/TCP',
    yaml: `spec:\n  podSelector:\n    matchLabels:\n      app: api\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          app: frontend\n    ports:\n    - port: 8080`,
  },
  {
    id: 'api-to-db',
    summary: 'db: from api on 5432',
    selects: app('db'),
    types: ['Ingress'],
    allows: (dir, peer, port) => dir === 'Ingress' && inShop(peer) && peer.id === 'api' && port === '5432/TCP',
    yaml: `spec:\n  podSelector:\n    matchLabels:\n      app: db\n  ingress:\n  - from:\n    - podSelector:\n        matchLabels:\n          app: api\n    ports:\n    - port: 5432`,
  },
  {
    id: 'allow-monitoring',
    summary: 'every shop pod: from namespace monitoring on 9090',
    selects: inShop,
    types: ['Ingress'],
    allows: (dir, peer, port) => dir === 'Ingress' && peer.ns === 'monitoring' && port === '9090/TCP',
    yaml: `spec:\n  podSelector: {}\n  ingress:\n  - from:\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: monitoring\n    ports:\n    - port: 9090`,
  },
  {
    id: 'default-deny-egress',
    summary: 'every shop pod: no egress',
    selects: inShop,
    types: ['Egress'],
    allows: () => false,
    yaml: `spec:\n  podSelector: {}\n  policyTypes:\n  - Egress`,
  },
  {
    id: 'allow-dns',
    summary: 'every shop pod: to cluster DNS on 53',
    selects: inShop,
    types: ['Egress'],
    allows: (dir, peer, port) => dir === 'Egress' && peer.ns === 'kube-system' && peer.id === 'coredns' && port.startsWith('53/'),
    yaml: `spec:\n  podSelector: {}\n  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - namespaceSelector:\n        matchLabels:\n          kubernetes.io/metadata.name: kube-system\n      podSelector:\n        matchLabels:\n          k8s-app: kube-dns\n    ports:\n    - port: 53\n      protocol: UDP\n    - port: 53\n      protocol: TCP`,
  },
  {
    id: 'allow-same-namespace',
    summary: 'every shop pod: to any shop pod',
    selects: inShop,
    types: ['Egress'],
    allows: (dir, peer) => dir === 'Egress' && inShop(peer),
    yaml: `spec:\n  podSelector: {}\n  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - podSelector: {}`,
  },
  {
    id: 'api-to-internet',
    summary: 'api: to outside addresses on 443',
    selects: app('api'),
    types: ['Egress'],
    allows: (dir, peer, port) => dir === 'Egress' && peer.ns === 'internet' && port === '443/TCP',
    yaml: `spec:\n  podSelector:\n    matchLabels:\n      app: api\n  policyTypes:\n  - Egress\n  egress:\n  - to:\n    - ipBlock:\n        cidr: 0.0.0.0/0\n        except:\n        - 10.0.0.0/8\n    ports:\n    - port: 443`,
  },
]

interface Side {
  ok: boolean
  text: string
}

/** One direction of the check: is the pod isolated that way, and if so, does any policy that selects it allow the peer? */
function side(pod: Pod, peer: Pod, port: string, dir: Direction, on: Policy[]): Side {
  const who = dir === 'Egress' ? `${pod.id} sending` : `${pod.id} receiving`
  if (pod.ns === 'internet') return { ok: true, text: `${pod.id} is outside the cluster. NetworkPolicy has no say there.` }
  const selecting = on.filter((p) => p.selects(pod) && p.types.includes(dir))
  if (!selecting.length) return { ok: true, text: `${who}: no policy selects it for ${dir}, so it is not isolated and anything goes.` }
  const allowing = selecting.filter((p) => p.allows(dir, peer, port))
  if (allowing.length) return { ok: true, text: `${who}: isolated, and ${allowing.map((p) => p.id).join(' and ')} allows this.` }
  return { ok: false, text: `${who}: isolated by ${selecting.map((p) => p.id).join(', ')}, and no rule allows ${peer.id} on ${port}.` }
}

function isolated(pod: Pod, dir: Direction, on: Policy[]) {
  return on.some((p) => p.selects(pod) && p.types.includes(dir))
}

/** Points along a gentle curve from a to b, for the line and for the packet's keyframes. */
function curve(a: Anchor, b: Anchor, bend: number, steps = 12) {
  const mx = (a.x + b.x) / 2
  const my = (a.y + b.y) / 2
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const cx = mx + (-dy / len) * bend
  const cy = my + (dx / len) * bend
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    const u = 1 - t
    return { x: u * u * a.x + 2 * u * t * cx + t * t * b.x, y: u * u * a.y + 2 * u * t * cy + t * t * b.y }
  })
}

/**
 * A NetworkPolicy playground: an online shop's namespace, a monitoring namespace, cluster DNS and an outside payment
 * API. Toggle policies and test connections; each one needs the sender's egress and the receiver's ingress to allow it.
 * Lessons use it as <PolicyLab />.
 */
export function PolicyLab() {
  const [enabled, setEnabled] = useState<Set<string>>(new Set(['default-deny-ingress', 'frontend-to-api']))
  const [focus, setFocus] = useState('default-deny-ingress')
  const [picked, setPicked] = useState('fe-db')
  const [shot, setShot] = useState(0)
  const { stage, anchor, anchors } = useAnchors(picked)

  const on = POLICIES.filter((p) => enabled.has(p.id))
  const results = CONNS.map((c) => {
    const from = PODS[c.from]
    const to = PODS[c.to]
    const egress = side(from, to, c.port, 'Egress', on)
    const ingress = side(to, from, c.port, 'Ingress', on)
    return { conn: c, egress, ingress, ok: egress.ok && ingress.ok }
  })
  const current = results.find((r) => r.conn.id === picked)!
  const policy = POLICIES.find((p) => p.id === focus)!

  const toggle = (id: string) => {
    setEnabled((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setFocus(id)
    setShot((n) => n + 1)
  }

  const a = anchors[current.conn.from]
  const b = anchors[current.conn.to]
  const bend = current.conn.id === 'fe-db' && a && b ? -Math.max(90, Math.min(130, Math.abs(b.x - a.x) * 0.3)) : 0
  const pts = a && b ? curve(a, b, bend) : []
  const stopAt = !current.egress.ok ? 3 : !current.ingress.ok ? pts.length - 3 : pts.length - 1
  const trail = pts.slice(0, stopAt + 1)
  const d = pts.length ? `M${pts.map((p) => `${p.x},${p.y}`).join(' L')}` : ''

  const pod = (id: PodId) => {
    const p = PODS[id]
    const inIso = isolated(p, 'Ingress', on)
    const outIso = isolated(p, 'Egress', on)
    const active = current.conn.from === id || current.conn.to === id
    return (
      <div key={id} ref={anchor(id)} className={`np-pod${active ? ' is-active' : ''}${p.ns === 'internet' ? ' is-ext' : ''}`}>
        <b>{id}</b>
        <small>{p.label}</small>
        {p.ns !== 'internet' && (
          <span className="np-iso">
            <i className={inIso ? 'is-iso' : undefined} title={inIso ? 'isolated for ingress' : 'open for ingress'}>
              in
            </i>
            <i className={outIso ? 'is-iso' : undefined} title={outIso ? 'isolated for egress' : 'open for egress'}>
              out
            </i>
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="dg tr np">
      <div className="np-policies" role="group" aria-label="NetworkPolicies in namespace shop">
        <span className="tr-kicker">NetworkPolicies in namespace shop</span>
        {POLICIES.map((p) => (
          <label key={p.id} className={`np-policy${enabled.has(p.id) ? ' is-on' : ''}${focus === p.id ? ' is-focus' : ''}`} title={`${p.types.join(', ')}: ${p.summary}`}>
            <input type="checkbox" checked={enabled.has(p.id)} onChange={() => toggle(p.id)} onFocus={() => setFocus(p.id)} />
            <i className={`np-dir is-${p.types[0].toLowerCase()}`}>{p.types[0] === 'Ingress' ? 'in' : 'out'}</i>
            <code>{p.id}</code>
          </label>
        ))}
      </div>

      <div className="np-map" ref={stage}>
        <svg className="tr-wires" aria-hidden>
          <path d={d} className="tr-wire is-off" />
          {trail.length > 1 && (
            <motion.path
              key={`${picked}-${shot}`}
              d={`M${trail.map((p) => `${p.x},${p.y}`).join(' L')}`}
              className={`tr-wire np-trail${current.ok ? '' : ' is-denied'}`}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
            />
          )}
        </svg>
        {trail.length > 1 && (
          <motion.span
            key={`dot-${picked}-${shot}`}
            className={`tr-dot ${current.ok ? 'is-good' : 'is-bad'}`}
            initial={{ x: trail[0].x, y: trail[0].y, opacity: 0 }}
            animate={{ x: trail.map((p) => p.x), y: trail.map((p) => p.y), opacity: 1 }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
          />
        )}
        <div className="np-ns is-monitoring">
          <span className="tr-kicker">ns monitoring</span>
          {pod('prometheus')}
        </div>
        <div className="np-ns is-internet">
          <span className="tr-kicker">outside the cluster</span>
          {pod('payments')}
        </div>
        <div className="np-ns is-shop">
          <span className="tr-kicker">ns shop</span>
          <div className="np-row">
            {pod('frontend')}
            {pod('api')}
            {pod('db')}
          </div>
        </div>
        <div className="np-ns is-system">
          <span className="tr-kicker">ns kube-system</span>
          {pod('coredns')}
        </div>
      </div>

      <div className="np-tests" role="radiogroup" aria-label="Connections to test">
        <span className="tr-kicker">Test a connection</span>
        {results.map((r) => (
          <button
            key={r.conn.id}
            type="button"
            role="radio"
            aria-checked={picked === r.conn.id}
            className={`np-test${r.ok ? ' is-ok' : ' is-no'}${picked === r.conn.id ? ' is-on' : ''}`}
            onClick={() => {
              setPicked(r.conn.id)
              setShot((n) => n + 1)
            }}
          >
            <span className="np-verdict" aria-label={r.ok ? 'allowed' : 'blocked'}>
              {r.ok ? '✓' : '✕'}
            </span>
            <code>
              {r.conn.from} → {r.conn.to}
            </code>
          </button>
        ))}
      </div>

      <div className="np-out">
        <div className="tr-panel np-why" aria-live="polite">
          <div className="tr-kicker">
            {current.conn.from} → {current.conn.to} · {current.conn.port} · {current.ok ? 'allowed' : 'blocked'}
          </div>
          <p className="np-purpose">{current.conn.why}</p>
          <p className={current.egress.ok ? 'tr-good' : 'tr-bad'}>
            <b>Egress</b> {current.egress.text}
          </p>
          <p className={current.ingress.ok ? 'tr-good' : 'tr-bad'}>
            <b>Ingress</b> {current.ingress.text}
          </p>
        </div>
        <pre className="tr-code np-yaml" aria-label={`NetworkPolicy ${policy.id}`}>
          <span className="k">kind</span>: NetworkPolicy{'\n'}
          <span className="k">metadata</span>:{'\n'}
          {'  '}
          <span className="k">name</span>: {policy.id}
          {'\n'}
          {'  '}
          <span className="k">namespace</span>: shop{'\n'}
          <span className="c">
            # {policy.types.join(', ')}: {policy.summary}
          </span>
          {'\n'}
          {policy.yaml}
        </pre>
      </div>
    </div>
  )
}
