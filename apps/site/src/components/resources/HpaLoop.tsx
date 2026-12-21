import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'
import { linePath, push, useWidth, yOf } from './chart'

/** Each tick is five seconds of cluster time. */
const STEP_S = 5
const TICK_MS = 220
const SYNC_TICKS = 3
const START_TICKS = 4
const SLOTS = 120
const H = 120
const REQUEST_M = 200
const TOLERANCE = 0.1
const MIN = 2
const MAX = 12

interface Pod {
  id: number
  age: number
}

interface Sim {
  tick: number
  pods: Pod[]
  nextPod: number
  util: number[]
  replicas: number[]
  /** Recent desired-replica recommendations with the tick they were made at, for the stabilization window. */
  recs: { tick: number; n: number }[]
  last: { current: number; util: number; raw: number; desired: number; note: string } | null
  events: LogEntry[]
  nextEvent: number
}

const ready = (p: Pod) => p.age >= START_TICKS

function initial(): Sim {
  return {
    tick: 0,
    pods: [0, 1, 2].map((id) => ({ id, age: START_TICKS })),
    nextPod: 3,
    util: Array(SLOTS).fill(45),
    replicas: Array(SLOTS).fill(3),
    recs: [],
    last: null,
    events: [],
    nextEvent: 0,
  }
}

function clock(tick: number) {
  const s = tick * STEP_S
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
}

function step(sim: Sim, load: number, target: number, windowTicks: number): Sim {
  const tick = sim.tick + 1
  const pods = sim.pods.map((p) => ({ ...p, age: p.age + 1 }))
  const readyPods = pods.filter(ready)
  const per = readyPods.length ? load / readyPods.length : 0
  const util = Math.round((per / REQUEST_M) * 100)
  let s: Sim = { ...sim, tick, pods, util: push(sim.util, util, SLOTS), replicas: push(sim.replicas, pods.length, SLOTS) }
  if (tick % SYNC_TICKS) return s

  // One HPA sync: desired = ceil(current × currentUtilization / target), skipped inside the tolerance.
  const current = pods.length
  const ratio = util / target
  const raw = Math.ceil(readyPods.length * ratio)
  let desired = current
  let note = ''
  if (Math.abs(ratio - 1) <= TOLERANCE) note = `ratio ${ratio.toFixed(2)} is within the 10% tolerance: no change`
  else {
    desired = Math.min(MAX, Math.max(MIN, raw))
    if (raw > MAX) note = `capped at maxReplicas ${MAX}`
    if (raw < MIN) note = `held at minReplicas ${MIN}`
  }
  const recs = [...s.recs.filter((r) => tick - r.tick < windowTicks), { tick, n: desired }]
  if (desired < current) {
    // Scaling down uses the highest recommendation in the stabilization window.
    const held = Math.min(current, Math.max(...recs.map((r) => r.n)))
    if (held > desired) {
      note = `wants ${desired}, but the window's highest recommendation is ${held}`
      desired = held
    }
  } else if (desired > current) {
    // Default scale-up policy: at most 4 pods or 100% more per 15 seconds, whichever is more.
    const cap = current + Math.max(4, current)
    if (desired > cap) {
      note = `wants ${desired}, scale-up policy allows ${cap} for now`
      desired = cap
    }
  }
  s = { ...s, recs, last: { current: readyPods.length, util, raw, desired, note } }

  if (desired > current) {
    const add = Array.from({ length: desired - current }, (_, i) => ({ id: s.nextPod + i, age: 0 }))
    s = { ...s, pods: [...s.pods, ...add], nextPod: s.nextPod + add.length }
    s = logEvent(s, `New size: ${desired}; reason: cpu resource utilization (percentage of request) above target`, 'good')
  } else if (desired < current) {
    s = { ...s, pods: s.pods.slice(0, desired) }
    s = logEvent(s, `New size: ${desired}; reason: All metrics below target`, 'warn')
  }
  return s
}

function logEvent(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, at: clock(sim.tick), text, tone }, ...sim.events].slice(0, 4), nextEvent: sim.nextEvent + 1 }
}

/**
 * A HorizontalPodAutoscaler holding average CPU at a target. Drag the traffic and watch each 15-second sync turn
 * utilization into a replica count, the new pods warm up, and the stabilization window slow the way back down.
 */
export function HpaLoop() {
  const [load, setLoad] = useState(270)
  const [target, setTarget] = useState<50 | 60 | 80>(60)
  const [win, setWin] = useState<'0s' | '300s'>('300s')
  const [sim, setSim] = useState(initial)
  const [chartRef, W] = useWidth<HTMLElement>()
  const windowTicks = win === '0s' ? 1 : 300 / STEP_S

  useInterval(() => setSim((s) => step(s, load, target, windowTicks)), TICK_MS)

  const util = sim.util.at(-1) ?? 0
  const ratio = util / target
  const readyCount = sim.pods.filter(ready).length
  const UTIL_MAX = 200
  const REP_MAX = 14
  const windowStart = Math.max(0, SLOTS - 1 - windowTicks)
  const last = sim.last

  return (
    <div className="dg res">
      <div className="dg-controls">
        <label className="dg-field res-slider">
          <span>traffic</span>
          <input type="range" min={0} max={2400} step={30} value={load} onChange={(e) => setLoad(Number(e.target.value))} aria-label="Traffic, in CPU millicores of work" />
          <output>{load}m of CPU work</output>
        </label>
      </div>
      <div className="dg-controls">
        <Segment label="target" value={target} options={[50, 60, 80] as const} onChange={setTarget} format={(v) => `${v}%`} />
        <Segment label="scaleDown window" value={win} options={['0s', '300s'] as const} onChange={setWin} />
      </div>

      <section className="res-chart" ref={chartRef}>
        <header>
          <span className="res-kind">cpu utilization</span>
          <span className="res-mono">{util}% of request</span>
          <span className="res-kind res-kind-rep">replicas</span>
          <span className="res-mono">
            {sim.pods.length} ({readyCount} ready)
          </span>
        </header>
        <svg className="dg-svg" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label={`Utilization ${util}%, ${sim.pods.length} replicas`}>
          {win === '300s' && <rect className="res-window" x={(windowStart / (SLOTS - 1)) * W} y={0} width={W - (windowStart / (SLOTS - 1)) * W} height={H} />}
          {[50, 100, 150].map((v) => (
            <line key={v} className="res-grid" x1="0" x2={W} y1={yOf(v, UTIL_MAX, H)} y2={yOf(v, UTIL_MAX, H)} />
          ))}
          <path d={linePath(sim.util, UTIL_MAX, H, SLOTS, W)} className="res-line" />
          <path d={linePath(sim.replicas, REP_MAX, H, SLOTS, W)} className="res-line is-mem res-step" />
          <motion.text className="res-rep-label" x={W - 6} textAnchor="end" animate={{ y: yOf(sim.pods.length, REP_MAX, H) < 24 ? yOf(sim.pods.length, REP_MAX, H) + 14 : yOf(sim.pods.length, REP_MAX, H) - 6 }} initial={false}>
            {sim.pods.length} {sim.pods.length === 1 ? 'replica' : 'replicas'}
          </motion.text>
          <g className="res-guide is-target">
            <motion.line x1="0" x2={W} animate={{ y1: yOf(target, UTIL_MAX, H), y2: yOf(target, UTIL_MAX, H) }} initial={false} />
            <motion.text x={6} animate={{ y: yOf(target, UTIL_MAX, H) - 5 }} initial={false}>
              target {target}%
            </motion.text>
          </g>
          {win === '300s' && (
            <text className="res-window-label" x={W - 6} y={H - 6} textAnchor="end">
              stabilization window, 5 min
            </text>
          )}
        </svg>
      </section>

      <div className="res-hpa-pods" aria-label={`${sim.pods.length} pods`}>
        <AnimatePresence initial={false} mode="popLayout">
          {sim.pods.map((p) => {
            const on = ready(p)
            const u = on && readyCount ? load / readyCount / REQUEST_M : 0
            return (
              <motion.div
                key={p.id}
                layout
                className={`res-hpa-pod${on ? '' : ' is-starting'}${u * 100 > target * 1.1 ? ' is-hot' : ''}`}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.6 }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              >
                <span className="res-hpa-fill" style={{ height: `${Math.min(u, 1.5) * 66}%` }} />
                <span className="res-hpa-target" style={{ bottom: `${(target / 100) * 66}%` }} />
                <span className="res-hpa-label">{on ? `${Math.round(u * 100)}%` : 'warming'}</span>
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>

      <div className="res-formula" aria-live="polite">
        <span className="res-prompt">every 15s</span>
        {last ? (
          <>
            <span>
              desired = ⌈ {last.current} × {last.util}% / {target}% ⌉ = <b>{last.raw}</b>
              {last.desired !== last.raw && (
                <>
                  {' '}
                  → <b>{last.desired}</b>
                </>
              )}
            </span>
            {last.note && <span className="res-muted">{last.note}</span>}
          </>
        ) : (
          <span>
            desired = ⌈ {readyCount} × {util}% / {target}% ⌉ = <b>{Math.ceil(readyCount * ratio)}</b>
          </span>
        )}
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => setLoad(1320)}>
          Rush hour
        </button>
        <button type="button" onClick={() => setLoad(150)}>
          Quiet night
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setLoad(270)
            setSim(initial())
          }}
        >
          Reset
        </button>
      </div>
      <EventLog events={sim.events} empty="Drag the traffic up. The HPA checks every 15 seconds." />
    </div>
  )
}
