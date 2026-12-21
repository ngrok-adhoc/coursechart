import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'
import { useInterval } from '../workloads/ui'

type Mode = 'none' | 'sidecar' | 'ambient'
type Wire = 'local' | 'plain' | 'mtls'

interface Req {
  id: number
  outcome: 'ok' | 'retried' | 'failed'
}

const MODES: [Mode, string][] = [
  ['none', 'No mesh'],
  ['sidecar', 'Sidecars'],
  ['ambient', 'Ambient'],
]

function route(mode: Mode, waypoint: boolean): { hops: string[]; wires: Wire[] } {
  if (mode === 'none') return { hops: ['fe', 'api'], wires: ['plain'] }
  if (mode === 'sidecar') return { hops: ['fe', 'fe-proxy', 'api-proxy', 'api'], wires: ['local', 'mtls', 'local'] }
  if (waypoint) return { hops: ['fe', 'zt1', 'wp', 'zt2', 'api'], wires: ['local', 'mtls', 'mtls', 'local'] }
  return { hops: ['fe', 'zt1', 'zt2', 'api'], wires: ['local', 'mtls', 'local'] }
}

const WIRE_LABEL: Record<Wire, string> = { local: '', plain: 'plain TCP', mtls: 'mTLS' }

/**
 * The same request from frontend to api with no mesh, with sidecar proxies, and in ambient mode with an optional
 * waypoint. The api fails one request in four; a retry policy only helps where a proxy reads HTTP. Lessons use it as
 * <MeshModes />.
 */
export function MeshModes() {
  const [mode, setMode] = useState<Mode>('sidecar')
  const [waypoint, setWaypoint] = useState(false)
  const [retry, setRetry] = useState(true)
  const [flying, setFlying] = useState<Req[]>([])
  const [stats, setStats] = useState({ sent: 0, retried: 0, failed: 0 })
  const next = useRef(0)
  const { hops, wires } = route(mode, waypoint)
  const { stage, anchor, anchors } = useAnchors(`${mode}-${waypoint}`)
  const l7 = mode === 'sidecar' || (mode === 'ambient' && waypoint)
  const retries = retry && l7

  useInterval(() => {
    const fails = Math.random() < 0.25
    const outcome: Req['outcome'] = !fails ? 'ok' : retries && Math.random() < 0.95 ? 'retried' : 'failed'
    setFlying((f) => [...f.slice(-8), { id: ++next.current, outcome }])
    setStats((s) => ({ sent: s.sent + 1, retried: s.retried + (outcome === 'retried' ? 1 : 0), failed: s.failed + (outcome === 'failed' ? 1 : 0) }))
  }, 900)

  const change = (fn: () => void) => {
    fn()
    setFlying([])
    setStats({ sent: 0, retried: 0, failed: 0 })
  }

  const points = hops.map((h) => anchors[h]).filter(Boolean)
  const ready = points.length === hops.length
  const proxy = (id: string, label: string) => (
    <motion.div key={id} ref={anchor(id)} className="ms-box is-proxy" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}>
      <span className="tr-kicker">{label}</span>
    </motion.div>
  )

  const rows = [
    {
      ok: mode !== 'none',
      name: 'Encrypted between pods',
      text: mode === 'none' ? 'Plain TCP across the pod network.' : mode === 'sidecar' ? 'Proxy to proxy, with mutual TLS.' : 'ztunnel to ztunnel, in an mTLS tunnel (HBONE).',
    },
    {
      ok: mode !== 'none',
      name: 'Knows who is calling',
      text: mode === 'none' ? 'Only an IP address, which changes with every pod.' : 'A certificate for the caller’s ServiceAccount.',
    },
    {
      ok: l7,
      name: 'HTTP retries, timeouts, routing',
      text: mode === 'none' ? 'Up to the app’s own code.' : mode === 'sidecar' ? 'Every sidecar reads HTTP.' : waypoint ? 'The waypoint reads HTTP.' : 'ztunnel never reads HTTP. Add a waypoint.',
    },
    {
      ok: mode !== 'sidecar',
      name: 'Pods unchanged',
      text:
        mode === 'none'
          ? 'Nothing to add.'
          : mode === 'sidecar'
            ? 'One proxy container in every pod, added when the pod restarts.'
            : 'One ztunnel per node. Label the namespace and running pods join.',
    },
  ]

  return (
    <div className="dg tr ms">
      <div className="ms-controls">
        <span className="dg-segment" role="radiogroup" aria-label="Data plane">
          {MODES.map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'is-on' : undefined} onClick={() => change(() => setMode(m))}>
              {label}
            </button>
          ))}
        </span>
        <label className={`dg-field dg-check${mode === 'ambient' ? '' : ' is-disabled'}`}>
          <input type="checkbox" checked={waypoint} disabled={mode !== 'ambient'} onChange={(e) => change(() => setWaypoint(e.target.checked))} />
          waypoint
        </label>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={retry} onChange={(e) => change(() => setRetry(e.target.checked))} />
          retry policy
        </label>
      </div>

      <div className="ms-stage" ref={stage}>
        <svg className="tr-wires" aria-hidden>
          {ready &&
            wires.map((w, i) => <path key={`${hops[i]}-${hops[i + 1]}`} d={edgePath(points[i], points[i + 1])} className={`tr-wire ms-wire is-${w}`} />)}
        </svg>
        {ready &&
          wires.map((w, i) =>
            WIRE_LABEL[w] ? (
              <span
                key={`label-${hops[i]}-${hops[i + 1]}`}
                className={`ms-wire-label is-${w}`}
                style={{ left: (points[i].x + points[i + 1].x) / 2, top: (points[i].y + points[i + 1].y) / 2 }}
              >
                {WIRE_LABEL[w]}
              </span>
            ) : null,
          )}

        <div className="ms-node is-one">
          <span className="tr-kicker">node 1</span>
          <div className="ms-pod">
            <span className="tr-kicker">pod frontend</span>
            <div className="ms-pod-row">
              <div ref={anchor('fe')} className="ms-box">
                <b>app</b>
              </div>
              <AnimatePresence>{mode === 'sidecar' && proxy('fe-proxy', 'proxy')}</AnimatePresence>
            </div>
          </div>
          <AnimatePresence>{mode === 'ambient' && proxy('zt1', 'ztunnel')}</AnimatePresence>
        </div>

        <div className="ms-middle">
          <AnimatePresence>{mode === 'ambient' && waypoint && proxy('wp', 'waypoint · L7')}</AnimatePresence>
        </div>

        <div className="ms-node is-two">
          <span className="tr-kicker">node 2</span>
          <AnimatePresence>{mode === 'ambient' && proxy('zt2', 'ztunnel')}</AnimatePresence>
          <div className="ms-pod">
            <span className="tr-kicker">pod api</span>
            <div className="ms-pod-row">
              <AnimatePresence>{mode === 'sidecar' && proxy('api-proxy', 'proxy')}</AnimatePresence>
              <div ref={anchor('api')} className="ms-box">
                <b>app</b>
              </div>
            </div>
          </div>
        </div>

        <AnimatePresence>
          {ready &&
            flying.map((r) => (
              <motion.span
                key={`${mode}-${waypoint}-${r.id}`}
                className={`tr-dot ${r.outcome === 'failed' ? 'is-bad' : r.outcome === 'retried' ? 'is-alt' : 'is-good'}`}
                initial={{ x: points[0].x, y: points[0].y, opacity: 0 }}
                animate={{ x: points.map((p) => p.x), y: points.map((p) => p.y), opacity: [0, 1, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.4, ease: 'linear' }}
                onAnimationComplete={() => setFlying((f) => f.filter((x) => x.id !== r.id))}
              />
            ))}
        </AnimatePresence>
      </div>

      <div className="ms-stats" aria-live="polite">
        <div className="tr-stat">
          <b>{stats.sent}</b>
          <small>requests</small>
        </div>
        <div className="tr-stat ms-retried">
          <b>{stats.retried}</b>
          <small>failed, then retried by a proxy</small>
        </div>
        <div className="tr-stat ms-failed">
          <b>{stats.failed}</b>
          <small>errors the frontend saw</small>
        </div>
      </div>
      <p className="dg-note">
        The api fails one request in four.{' '}
        {retry && !l7 ? 'The retry policy is set, but nothing on this path reads HTTP, so nothing can act on it.' : retries ? 'A proxy that reads HTTP sees the error response and sends the request again.' : ''}
      </p>

      <ul className="ms-caps">
        {rows.map((r) => (
          <li key={r.name} className={r.ok ? 'is-ok' : 'is-no'}>
            <span className="ms-mark" aria-label={r.ok ? 'yes' : 'no'}>
              {r.ok ? '✓' : '✕'}
            </span>
            <b>{r.name}</b>
            <small>{r.text}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}
