import { AnimatePresence, motion } from 'motion/react'
import { useReducer } from 'react'
import { Log, pushLog, type LogLine } from './ui'

interface Side {
  pods: number[]
  log: LogLine[]
}
interface State {
  replicas: number
  /** Pods that exist in the world. Both controllers manage their own copy of the same Website. */
  edge: Side
  level: Side
  running: boolean
  /** Changes the level-triggered controller will see on its next pass. The edge-triggered one has nothing to catch up from. */
  missed: number
  lastEvent: { kind: 'scale'; delta: number } | { kind: 'podDeleted' } | null
  serial: number
}

type Action = { type: 'scale'; delta: number } | { type: 'kill' } | { type: 'toggle' } | { type: 'replay' } | { type: 'reset' }

const START = 3

function pods(n: number, serial: number) {
  return Array.from({ length: n }, (_, i) => serial * 100 + i)
}

function initial(): State {
  return {
    replicas: START,
    edge: { pods: pods(START, 0), log: [{ id: 1, text: 'Running 3 pods for shop.' }] },
    level: { pods: pods(START, 0), log: [{ id: 1, text: 'Running 3 pods for shop.' }] },
    running: true,
    missed: 0,
    lastEvent: null,
    serial: 1,
  }
}

/** Grow or shrink a side's pods by n, giving new pods fresh ids so they animate in. */
function resize(side: Side, n: number, serial: number): number[] {
  if (n >= 0) return [...side.pods, ...pods(n, serial)]
  return side.pods.slice(0, Math.max(0, side.pods.length + n))
}

/** Level-triggered: read the spec and the pods, and fix the difference. The event itself is never consulted. */
function levelPass(s: State, cause: string): Side {
  const have = s.level.pods.length
  const diff = s.replicas - have
  const action = diff > 0 ? `create ${diff}` : diff < 0 ? `delete ${-diff}` : 'nothing to do'
  return {
    pods: resize(s.level, diff, s.serial),
    log: pushLog(s.level.log, `${cause} Read: wants ${s.replicas}, has ${have}. ${action[0].toUpperCase()}${action.slice(1)}.`, diff ? undefined : 'good', 4),
  }
}

/** Edge-triggered: apply what the event says changed. Without the event, it does nothing. */
function edgeApply(s: State, ev: NonNullable<State['lastEvent']>, again = false): Side {
  const delta = ev.kind === 'scale' ? ev.delta : 1
  const what = ev.kind === 'scale' ? `replicas ${ev.delta > 0 ? '+' : ''}${ev.delta}` : 'a pod was deleted'
  const act = delta > 0 ? `create ${delta}` : `delete ${-delta}`
  return {
    pods: resize(s.edge, delta, s.serial),
    log: pushLog(s.edge.log, `${again ? 'Same event again' : 'Event'}: ${what}. ${act[0].toUpperCase()}${act.slice(1)}.`, again ? 'bad' : undefined, 4),
  }
}

function reduce(s: State, a: Action): State {
  const serial = s.serial + 1
  switch (a.type) {
    case 'reset':
      return initial()
    case 'scale': {
      const replicas = Math.max(0, s.replicas + a.delta)
      const delta = replicas - s.replicas
      if (!delta) return s
      const ev = { kind: 'scale', delta } as const
      const next = { ...s, replicas, serial, lastEvent: ev }
      if (!s.running) {
        return {
          ...next,
          missed: s.missed + 1,
          edge: { ...s.edge, log: pushLog(s.edge.log, `Missed: replicas ${delta > 0 ? '+' : ''}${delta} while stopped.`, 'bad', 4) },
          level: { ...s.level, log: pushLog(s.level.log, `Stopped. spec.replicas is now ${replicas}.`, 'warn', 4) },
        }
      }
      return { ...next, edge: edgeApply(next, ev), level: levelPass(next, 'Woken by shop.') }
    }
    case 'kill': {
      if (!s.edge.pods.length && !s.level.pods.length) return s
      const ev = { kind: 'podDeleted' } as const
      const next = {
        ...s,
        serial,
        lastEvent: ev,
        edge: { ...s.edge, pods: s.edge.pods.slice(1) },
        level: { ...s.level, pods: s.level.pods.slice(1) },
      }
      if (!s.running) {
        return {
          ...next,
          missed: s.missed + 1,
          edge: { ...next.edge, log: pushLog(s.edge.log, 'Missed: a pod was deleted while stopped.', 'bad', 4) },
          level: { ...next.level, log: pushLog(s.level.log, 'Stopped. A pod was deleted.', 'warn', 4) },
        }
      }
      return { ...next, edge: s.edge.pods.length ? edgeApply(next, ev) : next.edge, level: levelPass(next, 'Woken by a pod.') }
    }
    case 'toggle': {
      if (s.running) {
        return {
          ...s,
          serial,
          running: false,
          edge: { ...s.edge, log: pushLog(s.edge.log, 'Controller stopped.', 'warn', 4) },
          level: { ...s.level, log: pushLog(s.level.log, 'Controller stopped.', 'warn', 4) },
        }
      }
      const next = { ...s, serial, running: true, missed: 0 }
      return {
        ...next,
        edge: { ...s.edge, log: pushLog(s.edge.log, `Started. ${s.missed ? `The ${s.missed === 1 ? 'missed event is' : `${s.missed} missed events are`} gone, so nothing to do.` : 'No new events.'}`, s.missed ? 'bad' : undefined, 4) },
        level: levelPass(next, 'Started, listed everything.'),
      }
    }
    case 'replay': {
      if (!s.running || !s.lastEvent) return s
      const next = { ...s, serial }
      return { ...next, edge: edgeApply(next, s.lastEvent, true), level: levelPass(next, 'Same key again.') }
    }
  }
}

function Panel({ title, sub, side, replicas, running }: { title: string; sub: string; side: Side; replicas: number; running: boolean }) {
  const have = side.pods.length
  const ok = have === replicas
  return (
    <section className={`ct-panel ct-lv-panel${ok ? ' is-ok' : ' is-off'}${running ? '' : ' is-stopped'}`}>
      <header className="ct-head">
        <span>{title}</span>
        <small>{sub}</small>
      </header>
      <div className="ct-lv-pods" aria-label={`${have} pods running`}>
        <AnimatePresence initial={false}>
          {side.pods.map((p) => (
            <motion.span key={p} className="ct-lv-pod" layout initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }} />
          ))}
        </AnimatePresence>
        {!have && <span className="ct-empty">no pods</span>}
      </div>
      <div className="ct-lv-status">
        <span>
          {have} running · spec wants {replicas}
        </span>
        <span className={`ct-tag ${ok ? 'is-good' : 'is-bad'}`}>{ok ? 'matches' : `${have > replicas ? '+' : ''}${have - replicas} off`}</span>
      </div>
      <Log lines={side.log} />
    </section>
  )
}

/**
 * The same Website handled by an edge-triggered controller, which applies each event's change, and a level-triggered one,
 * which reads the current state and fixes the difference. Stop the controller, change things, start it again, or deliver an
 * event twice. Lessons use it as <LevelVsEdge />.
 */
export function LevelVsEdge() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)

  return (
    <div className="dg ct ct-lv">
      <div className="ct-lv-spec">
        <span className="ct-head">Website shop</span>
        <code>
          spec.replicas: <motion.b key={s.replicas} initial={{ color: '#ffc27a' }} animate={{ color: 'var(--cc-text)' }} transition={{ duration: 1 }}>{s.replicas}</motion.b>
        </code>
        <span className={`ct-tag ${s.running ? 'is-good' : 'is-bad'}`}>{s.running ? 'controllers running' : `controllers stopped${s.missed ? ` · ${s.missed} change${s.missed === 1 ? '' : 's'} since` : ''}`}</span>
      </div>

      <div className="ct-lv-grid">
        <Panel title="Edge-triggered" sub="applies each event" side={s.edge} replicas={s.replicas} running={s.running} />
        <Panel title="Level-triggered" sub="reads state, fixes the difference" side={s.level} replicas={s.replicas} running={s.running} />
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => dispatch({ type: 'scale', delta: 2 })} disabled={s.replicas + 2 > 10}>
          Scale up <small>+2</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'scale', delta: -1 })} disabled={s.replicas <= 0}>
          Scale down <small>−1</small>
        </button>
        <button type="button" className="is-bad" onClick={() => dispatch({ type: 'kill' })}>
          Delete a pod
        </button>
        <button type="button" className={s.running ? 'is-bad' : undefined} onClick={() => dispatch({ type: 'toggle' })}>
          {s.running ? 'Stop the controllers' : 'Start the controllers'}
        </button>
        <button type="button" onClick={() => dispatch({ type: 'replay' })} disabled={!s.running || !s.lastEvent}>
          Deliver the last event twice
        </button>
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>
    </div>
  )
}
