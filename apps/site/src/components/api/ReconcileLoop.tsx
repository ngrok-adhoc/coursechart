import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useReducer } from 'react'

type PodState = 'starting' | 'ready' | 'stopping'
interface Pod {
  id: string
  state: PodState
  age: number
}
interface Edit {
  generation: number
  replicas: number
  /** read: the controller acted on it. skipped: a newer edit replaced it before the controller looked. */
  fate: 'pending' | 'read' | 'skipped'
}
interface LogLine {
  id: number
  text: string
  tone?: 'good' | 'warn' | 'bad'
}
interface State {
  replicas: number
  generation: number
  edits: Edit[]
  pods: Pod[]
  stage: number
  /** Ticks the controller has run; turns the ring without spinning back at the end of a lap. */
  step: number
  observed: { generation: number; replicas: number; have: number } | null
  plan: number
  status: { observedGeneration: number; replicas: number; readyReplicas: number }
  paused: boolean
  log: LogLine[]
  serial: number
}

type Action = { type: 'tick' } | { type: 'scale'; by: number } | { type: 'kill'; id?: string } | { type: 'pause' } | { type: 'reset' }

const STAGES = ['Observe', 'Diff', 'Act', 'Report'] as const
const TICK_MS = 950
const START_TICKS = 3
const MAX = 6
const SUFFIXES = ['x2k4q', 'p8dzm', 'lq6tw', '9hvrn', 'c4b7s', 'tz81w', 'm3kfa', 'r6yqe', 'h0vbn', 'w5jdu', 'e7gxs', 'k1nzo']

function initial(): State {
  return {
    replicas: 3,
    generation: 1,
    edits: [{ generation: 1, replicas: 3, fate: 'read' }],
    pods: SUFFIXES.slice(0, 3).map((s) => ({ id: `web-${s}`, state: 'ready', age: START_TICKS })),
    stage: 0,
    step: 0,
    observed: null,
    plan: 0,
    status: { observedGeneration: 1, replicas: 3, readyReplicas: 3 },
    paused: false,
    log: [{ id: 0, text: 'In sync: 3 pods wanted, 3 running.', tone: 'good' }],
    serial: 3,
  }
}

const live = (pods: Pod[]) => pods.filter((p) => p.state !== 'stopping')

function log(s: State, text: string, tone?: LogLine['tone']): LogLine[] {
  const id = (s.log[0]?.id ?? 0) + 1
  return [{ id, text, tone }, ...s.log].slice(0, 5)
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial()
    case 'pause':
      return { ...s, paused: !s.paused, log: log(s, s.paused ? 'Controller resumed.' : 'Controller stopped. Nothing reconciles now.', s.paused ? undefined : 'warn') }
    case 'scale': {
      const replicas = Math.max(0, Math.min(MAX, s.replicas + a.by))
      if (replicas === s.replicas) return s
      const generation = s.generation + 1
      const edits = [...s.edits, { generation, replicas, fate: 'pending' as const }].slice(-6)
      return { ...s, replicas, generation, edits, log: log(s, `You set spec.replicas to ${replicas}. generation is now ${generation}.`) }
    }
    case 'kill': {
      const target = a.id ? s.pods.find((p) => p.id === a.id) : live(s.pods)[0]
      if (!target || target.state === 'stopping') return s
      return { ...s, pods: s.pods.filter((p) => p !== target), log: log(s, `${target.id} died. Its node failed.`, 'bad') }
    }
    case 'tick': {
      // Pods move on whether or not the controller runs: the kubelet starts and stops them.
      let pods = s.pods
        .filter((p) => !(p.state === 'stopping' && p.age >= 1))
        .map((p) => ({ ...p, age: p.age + 1, state: p.state === 'starting' && p.age + 1 >= START_TICKS ? ('ready' as const) : p.state }))
      if (s.paused) return { ...s, pods }
      const next = { ...s, pods, stage: (s.stage + 1) % 4, step: s.step + 1 }
      if (s.stage === 0) {
        const have = live(pods).length
        const edits = s.edits.map((e) => (e.fate !== 'pending' ? e : { ...e, fate: e.generation === s.generation ? ('read' as const) : ('skipped' as const) }))
        return { ...next, edits, observed: { generation: s.generation, replicas: s.replicas, have } }
      }
      if (s.stage === 1) {
        const o = s.observed!
        return { ...next, plan: o.replicas - o.have }
      }
      if (s.stage === 2) {
        if (s.plan > 0) {
          let serial = s.serial
          const made = Array.from({ length: s.plan }, () => ({ id: `web-${SUFFIXES[serial++ % SUFFIXES.length]}`, state: 'starting' as const, age: 0 }))
          pods = [...pods, ...made]
          return { ...next, pods, serial, log: log(s, `Created ${s.plan} pod${s.plan > 1 ? 's' : ''} to close the gap.`, 'good') }
        }
        if (s.plan < 0) {
          const extra = live(pods).slice(s.plan).map((p) => p.id)
          pods = pods.map((p) => (extra.includes(p.id) ? { ...p, state: 'stopping' as const, age: 0 } : p))
          return { ...next, pods, log: log(s, `Deleted ${-s.plan} extra pod${s.plan < -1 ? 's' : ''}.`, 'warn') }
        }
        return next
      }
      const status = { observedGeneration: s.observed!.generation, replicas: live(pods).length, readyReplicas: pods.filter((p) => p.state === 'ready').length }
      const changed = status.observedGeneration !== s.status.observedGeneration || status.replicas !== s.status.replicas || status.readyReplicas !== s.status.readyReplicas
      const synced = status.readyReplicas === s.replicas && status.replicas === s.replicas && status.observedGeneration === s.generation
      return {
        ...next,
        status,
        log: changed ? log(s, synced ? `In sync: ${s.replicas} wanted, ${s.replicas} ready. Status updated.` : `Status updated: ${status.readyReplicas} of ${status.replicas} ready.`, synced ? 'good' : undefined) : s.log,
      }
    }
  }
}

function thought(s: State) {
  if (s.paused) return ['stopped', 'not watching']
  const o = s.observed
  if (!o) return ['watching', 'in sync']
  if (s.stage === 1) return ['observed', `want ${o.replicas} · have ${o.have}`]
  if (s.stage === 2) return ['diffed', s.plan === 0 ? 'nothing to do' : s.plan > 0 ? `create ${s.plan}` : `delete ${-s.plan}`]
  if (s.stage === 3) return ['acted', s.plan === 0 ? 'no change' : s.plan > 0 ? `+${s.plan} pod${s.plan > 1 ? 's' : ''}` : `${s.plan} pod${s.plan < -1 ? 's' : ''}`]
  return ['reported', `${s.status.readyReplicas}/${s.status.replicas} ready`]
}

/**
 * A ReplicaSet controller's reconcile loop: observe, diff, act, report, forever.
 * Change spec.replicas, kill pods, or stop the controller and watch status catch up. Lessons use it as <ReconcileLoop />.
 */
export function ReconcileLoop() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)

  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), TICK_MS)
    return () => window.clearInterval(t)
  }, [])

  // The ring points at the stage that just ran.
  const angle = (s.step - 1) * 90
  const done = (s.stage + 3) % 4
  const stale = s.status.observedGeneration !== s.generation
  const [head, sub] = thought(s)

  return (
    <div className="dg ax rl">
      <div className="rl-state">
        <div className="ax-panel rl-card is-you">
          <div className="ax-caption">
            spec <span>you write it</span>
          </div>
          <div className="rl-big">
            <button type="button" aria-label="Fewer replicas" onClick={() => dispatch({ type: 'scale', by: -1 })} disabled={s.replicas === 0}>
              −
            </button>
            <motion.span key={s.replicas} initial={{ scale: 1.4, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }}>
              {s.replicas}
            </motion.span>
            <button type="button" aria-label="More replicas" onClick={() => dispatch({ type: 'scale', by: 1 })} disabled={s.replicas === MAX}>
              +
            </button>
          </div>
          <dl className="rl-fields">
            <dt>replicas</dt>
            <dd>{s.replicas}</dd>
            <dt>generation</dt>
            <dd>{s.generation}</dd>
          </dl>
        </div>
        <div className={`ax-panel rl-card is-controller${stale ? ' is-stale' : ''}`}>
          <div className="ax-caption">
            status <span>the controller writes it</span>
          </div>
          <div className="rl-big rl-ready">
            <span>{s.status.readyReplicas}</span>
            <small>/ {s.status.replicas} ready</small>
          </div>
          <dl className="rl-fields">
            <dt>observedGeneration</dt>
            <dd className={stale ? 'is-warn' : undefined}>{s.status.observedGeneration}</dd>
          </dl>
          <div className={`rl-badge${stale ? ' is-warn' : ''}`}>{stale ? 'behind your latest spec' : 'describes the latest spec'}</div>
        </div>
      </div>

      <div className="rl-stage">
        <div className="rl-ring" role="img" aria-label={`Controller stage: ${STAGES[done]}. ${head} ${sub}`}>
          <svg viewBox="0 0 280 212" className="dg-svg">
            <defs>
              <linearGradient id="rl-arc" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0" stopColor="var(--ax-controller)" stopOpacity="0" />
                <stop offset="1" stopColor="var(--ax-controller)" stopOpacity="0.9" />
              </linearGradient>
            </defs>
            <circle cx="140" cy="106" r="78" fill="none" stroke="var(--cc-border)" strokeWidth="1.5" strokeDasharray="2 5" />
            <motion.g animate={{ rotate: angle }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
              {/* Invisible full ring, so the group rotates around the ring's centre. */}
              <circle cx="140" cy="106" r="78" fill="none" stroke="none" />
              <path d="M 62 106 A 78 78 0 0 1 140 28" fill="none" stroke="url(#rl-arc)" strokeWidth="3" strokeLinecap="round" opacity={s.paused ? 0.25 : 1} />
              <circle cx="140" cy="28" r="6" fill="var(--ax-controller)" opacity={s.paused ? 0.3 : 1} style={{ filter: 'drop-shadow(0 0 6px var(--ax-controller))' }} />
            </motion.g>
            {STAGES.map((label, i) => {
              const a = (i * Math.PI) / 2 - Math.PI / 2
              const on = i === done && !s.paused
              const lx = 140 + Math.cos(a) * 90
              const ly = 106 + Math.sin(a) * 92 + (i === 0 ? 0 : i === 2 ? 10 : 4)
              return (
                <g key={label}>
                  <circle cx={140 + Math.cos(a) * 78} cy={106 + Math.sin(a) * 78} r="3" fill={on ? 'var(--ax-controller)' : 'var(--cc-muted)'} />
                  <text x={lx} y={ly} textAnchor={i === 1 ? 'start' : i === 3 ? 'end' : 'middle'} className="rl-stage-label" fill={on ? 'var(--cc-text)' : 'var(--cc-muted)'}>
                    {label}
                  </text>
                </g>
              )
            })}
            <text x="140" y="101" textAnchor="middle" className="rl-head">
              {head}
            </text>
            <text x="140" y="120" textAnchor="middle" className="rl-sub">
              {sub}
            </text>
          </svg>
        </div>

        <div className="ax-panel rl-world">
          <div className="ax-caption">
            pods that exist <span>tap one to kill it</span>
          </div>
          <div className="rl-pods">
            <AnimatePresence mode="popLayout">
              {s.pods.map((p) => (
                <motion.button
                  layout
                  type="button"
                  key={p.id}
                  className={`rl-pod is-${p.state}`}
                  onClick={() => dispatch({ type: 'kill', id: p.id })}
                  disabled={p.state === 'stopping'}
                  title={`Kill ${p.id}`}
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: p.state === 'stopping' ? 0.4 : 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.5, filter: 'blur(4px)' }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                >
                  <i />
                  <span>{p.id}</span>
                  <small>{p.state === 'starting' ? 'starting' : p.state === 'stopping' ? 'stopping' : 'ready'}</small>
                </motion.button>
              ))}
            </AnimatePresence>
            {s.pods.length === 0 && <div className="dg-empty">No pods.</div>}
          </div>
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" className="is-bad" onClick={() => dispatch({ type: 'kill' })} disabled={live(s.pods).length === 0}>
          Kill a pod
        </button>
        <button type="button" onClick={() => dispatch({ type: 'pause' })}>
          {s.paused ? 'Start the controller' : 'Stop the controller'}
        </button>
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>

      <div className="rl-bottom">
        <div className="ax-panel rl-edits">
          <div className="ax-caption">your edits to spec</div>
          <ol>
            <AnimatePresence initial={false}>
              {s.edits.map((e) => (
                <motion.li key={e.generation} className={`is-${e.fate}`} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                  <span>gen {e.generation}</span>
                  <b>replicas {e.replicas}</b>
                  <small>{e.fate === 'read' ? 'acted on' : e.fate === 'skipped' ? 'never seen' : 'waiting'}</small>
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        </div>
        <ol className="dg-events rl-log" aria-live="polite">
          {s.log.map((e) => (
            <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              {e.text}
            </motion.li>
          ))}
        </ol>
      </div>
    </div>
  )
}
