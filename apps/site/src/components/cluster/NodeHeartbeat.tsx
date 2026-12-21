import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useReducer } from 'react'

type NodeName = 'node-a' | 'node-b'

interface Pod {
  id: number
  name: string
  node: NodeName
  owner: 'Deployment' | 'DaemonSet'
  /** tolerationSeconds for the unreachable taint, or null for a toleration with none (never evicted). */
  tol: number | null
  state: 'Running' | 'Terminating' | 'ContainerCreating'
  since: number
}

interface Ev {
  id: number
  at: number
  text: string
  tone?: 'good' | 'warn' | 'bad'
}

interface State {
  t: number
  online: boolean
  lastRenew: number
  renewals: number
  failures: number
  ready: 'True' | 'Unknown'
  taintAt: number | null
  pods: Pod[]
  events: Ev[]
  seq: number
}

const LEASE_EVERY = 10
const GRACE = 50

const START_PODS: Pod[] = [
  { id: 1, name: 'web-6c9f-h2x', node: 'node-a', owner: 'Deployment', tol: 300, state: 'Running', since: 0 },
  { id: 2, name: 'api-58d4-k7q', node: 'node-a', owner: 'Deployment', tol: 60, state: 'Running', since: 0 },
  { id: 3, name: 'log-agent-a1', node: 'node-a', owner: 'DaemonSet', tol: null, state: 'Running', since: 0 },
  { id: 4, name: 'log-agent-b4', node: 'node-b', owner: 'DaemonSet', tol: null, state: 'Running', since: 0 },
]

const initial = (): State => ({
  t: 0,
  online: true,
  lastRenew: 0,
  renewals: 0,
  failures: 0,
  ready: 'True',
  taintAt: null,
  pods: START_PODS,
  events: [{ id: 0, at: 0, text: 'node-a and node-b are Ready. Each kubelet renews its Lease every 10s.' }],
  seq: 1,
})

type Action = { type: 'tick'; dt: number } | { type: 'cut' } | { type: 'restore' } | { type: 'reset' }

const suffix = ['m3z', 'p9r', 'w2c', 'd8n', 'x5t', 'q1j']

function reducer(s: State, a: Action): State {
  if (a.type === 'reset') return initial()
  const events = [...s.events]
  let seq = s.seq
  const log = (at: number, text: string, tone?: Ev['tone']) => events.unshift({ id: seq++, at, text, tone })

  if (a.type === 'cut') {
    if (!s.online) return s
    log(s.t, 'node-a loses its network. Its kubelet keeps running pods but can no longer reach the API server.', 'bad')
    return { ...s, online: false, events: events.slice(0, 7), seq }
  }
  if (a.type === 'restore') {
    if (s.online) return s
    const gone = s.pods.filter((p) => p.node === 'node-a' && p.state === 'Terminating')
    log(s.t, 'Network back. The kubelet renews its Lease and reports Ready.', 'good')
    if (s.taintAt !== null) log(s.t, 'Node controller removes the unreachable taint.', 'good')
    if (gone.length) log(s.t, `The kubelet hears about the evictions and stops ${gone.map((p) => p.name).join(', ')}.`)
    return {
      ...s,
      online: true,
      lastRenew: s.t,
      renewals: s.renewals + 1,
      ready: 'True',
      taintAt: null,
      pods: s.pods.filter((p) => !gone.includes(p)),
      events: events.slice(0, 7),
      seq,
    }
  }

  const t = s.t + a.dt
  let { lastRenew, renewals, failures, ready, taintAt } = s
  let pods = s.pods
  if (Math.floor(t / LEASE_EVERY) > Math.floor(s.t / LEASE_EVERY)) {
    if (s.online) {
      lastRenew = Math.floor(t / LEASE_EVERY) * LEASE_EVERY
      renewals++
    } else {
      failures++
    }
  }
  if (!s.online && ready === 'True' && t - lastRenew >= GRACE) {
    ready = 'Unknown'
    taintAt = t
    log(t, `No heartbeat for ${GRACE}s. The node controller sets Ready=Unknown.`, 'warn')
    log(t, 'It taints node-a with node.kubernetes.io/unreachable:NoExecute.', 'warn')
  }
  if (taintAt !== null) {
    const expired = pods.filter((p) => p.node === 'node-a' && p.state === 'Running' && p.tol !== null && t - taintAt! >= p.tol)
    if (expired.length) {
      const replacements: Pod[] = expired.map((p) => ({
        ...p,
        id: 100 + seq,
        name: `${p.name.slice(0, -3)}${suffix[seq % suffix.length]}`,
        node: 'node-b',
        state: 'ContainerCreating',
        since: t,
      }))
      for (const p of expired) {
        log(t, `${p.name} used up its ${p.tol}s toleration. It's evicted, and its Deployment creates a replacement.`, 'bad')
      }
      pods = [...pods.map((p) => (expired.includes(p) ? { ...p, state: 'Terminating' as const, since: t } : p)), ...replacements]
    }
  }
  if (pods.some((p) => p.state === 'ContainerCreating' && t - p.since >= 8)) {
    pods = pods.map((p) => (p.state === 'ContainerCreating' && t - p.since >= 8 ? { ...p, state: 'Running' } : p))
  }
  return { ...s, t, lastRenew, renewals, failures, ready, taintAt, pods, events: events.slice(0, 7), seq }
}

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/**
 * Two nodes and a simulated clock. Cut node-a's network and watch its Lease go stale, the node turn Unknown and
 * get tainted, and each pod leave when its tolerationSeconds runs out. DaemonSet pods tolerate it forever.
 */
export function NodeHeartbeat() {
  const [s, dispatch] = useReducer(reducer, undefined, initial)
  const [speed, setSpeed] = useReducer((_: number, v: number) => v, 10)

  useEffect(() => {
    // Advance by real elapsed time, so the simulated clock stays true when the browser throttles timers.
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      dispatch({ type: 'tick', dt: Math.min(5, ((now - last) / 1000) * speed) })
      last = now
    }, 100)
    return () => clearInterval(id)
  }, [speed])

  const ago = s.t - s.lastRenew
  const silence = Math.min(1, ago / GRACE)
  const silenceTone = s.online ? 'good' : ago >= GRACE ? 'bad' : 'warn'

  return (
    <div className="dg cl cl-beat">
      <div className="cl-beat-bar">
        <span className="cl-clock" aria-label={`Simulated time ${clock(s.t)}`}>
          <span className="cl-caption">sim time</span>
          {clock(s.t)}
        </span>
        <span className="dg-segment" role="radiogroup" aria-label="Speed">
          {[10, 30].map((v) => (
            <button key={v} type="button" role="radio" aria-checked={speed === v} className={speed === v ? 'is-on' : undefined} onClick={() => setSpeed(v)}>
              {v}×
            </button>
          ))}
        </span>
      </div>

      <section className="cl-panel cl-cp" aria-label="Control plane">
        <div className="cl-panel-head">
          <span>node controller</span>
          <span className="cl-dim">grace {GRACE}s</span>
        </div>
        <div className="cl-cp-body">
          <div className="cl-cp-row">
            <span className="cl-row-label">node-a last heartbeat</span>
            <span className={`cl-ago is-${silenceTone}`}>{Math.floor(ago)}s ago</span>
          </div>
          <div className="cl-meter" role="meter" aria-valuemin={0} aria-valuemax={GRACE} aria-valuenow={Math.min(GRACE, Math.floor(ago))} aria-label="Seconds since the last heartbeat">
            <div className={`cl-meter-fill is-${silenceTone}`} style={{ transform: `scaleX(${silence})` }} />
            <span className="cl-meter-mark" style={{ left: `${(LEASE_EVERY / GRACE) * 100}%` }} />
          </div>
        </div>
      </section>

      <div className={`cl-wire${s.online ? '' : ' is-cut'}`} aria-hidden>
        <span className="cl-wire-line" />
        <AnimatePresence>
          {s.online && (
            <motion.span
              key={`ok-${s.renewals}`}
              className="cl-wire-dot"
              initial={{ y: 30, opacity: 0 }}
              animate={{ y: [30, -2], opacity: [0, 1, 1, 0] }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
            />
          )}
          {!s.online && s.failures > 0 && (
            <motion.span key={`fail-${s.failures}`} className="cl-wire-dot is-bad" initial={{ y: 30, opacity: 0 }} animate={{ y: [30, 14], opacity: [0, 1, 0] }} transition={{ duration: 0.7 }} />
          )}
        </AnimatePresence>
        {!s.online && <span className="cl-wire-cut">✕</span>}
      </div>

      <div className="cl-nodes cl-nodes-2">
        {(['node-a', 'node-b'] as const).map((n) => {
          const unknown = n === 'node-a' && s.ready === 'Unknown'
          return (
            <div key={n} className={`cl-node${unknown ? ' is-unknown' : ''}${n === 'node-a' && !s.online ? ' is-cut' : ''}`}>
              <div className="cl-node-head">
                <span>{n}</span>
                <span className={unknown ? 'cl-bad-text' : 'cl-good-text'}>{unknown ? 'Unknown' : 'Ready'}</span>
              </div>
              <div className="cl-kubelet">
                <span className={`cl-heart${n === 'node-b' || s.online ? ' is-beating' : ''}`} aria-hidden />
                kubelet
              </div>
              <AnimatePresence>
                {unknown && (
                  <motion.span className="cl-taint is-noexecute is-on cl-taint-static" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                    <span className="cl-taint-mark" aria-hidden />
                    <span className="cl-taint-text">
                      node.kubernetes.io/
                      <wbr />
                      unreachable
                      <small>NoExecute</small>
                    </span>
                  </motion.span>
                )}
              </AnimatePresence>
              <div className="cl-beat-pods">
                <AnimatePresence mode="popLayout">
                  {s.pods
                    .filter((p) => p.node === n)
                    .map((p) => {
                      const left = s.taintAt !== null && p.tol !== null && p.state === 'Running' && n === 'node-a' ? Math.max(0, p.tol - (s.t - s.taintAt)) : null
                      return (
                        <motion.div
                          key={p.id}
                          layout
                          className={`cl-beat-pod is-${p.state.toLowerCase()}`}
                          initial={{ opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.35 }}
                        >
                          <div className="cl-beat-pod-top">
                            <span className="cl-beat-pod-name">{p.name}</span>
                            <span className="cl-beat-pod-state">{p.state}</span>
                          </div>
                          <div className="cl-beat-pod-tol">{p.owner === 'DaemonSet' ? 'DaemonSet · tolerates forever' : `tolerationSeconds ${p.tol}`}</div>
                          {left !== null && (
                            <div className="cl-countdown">
                              <div className="cl-countdown-fill" style={{ transform: `scaleX(${left / p.tol!})` }} />
                              <span>evicted in {clock(left)}</span>
                            </div>
                          )}
                        </motion.div>
                      )
                    })}
                </AnimatePresence>
              </div>
            </div>
          )
        })}
      </div>

      <div className="dg-actions">
        {s.online ? (
          <button type="button" className="is-bad" onClick={() => dispatch({ type: 'cut' })}>
            Cut node-a's network
          </button>
        ) : (
          <button type="button" onClick={() => dispatch({ type: 'restore' })}>
            Restore the network
          </button>
        )}
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>

      <ol className="dg-events cl-events" aria-live="polite">
        {s.events.map((e) => (
          <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
            <time>{clock(e.at)}</time>
            <span>{e.text}</span>
          </motion.li>
        ))}
      </ol>
    </div>
  )
}
