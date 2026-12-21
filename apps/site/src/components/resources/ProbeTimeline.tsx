import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'
import { useWidth } from './chart'

/** One simulated second per tick. */
const TICK_MS = 260
/** Seconds of history kept; phones show the most recent half. */
const WINDOW = 60

const PROBES = {
  startup: { period: 2, failureThreshold: 15 },
  liveness: { period: 3, failureThreshold: 3 },
  readiness: { period: 2, failureThreshold: 2 },
} as const
type Kind = keyof typeof PROBES

type Fault = 'none' | 'deadlock' | 'dependency'

interface Dot {
  t: number
  kind: Kind
  ok: boolean
}

interface Span {
  from: number
  to: number | null
  kind: 'booting' | 'running' | 'restarting' | 'ready'
}

interface Sim {
  t: number
  fault: Fault
  /** When the current container instance started, or null while it waits to restart. */
  startedAt: number | null
  restartAt: number
  booted: boolean
  started: boolean
  ready: boolean
  fails: Record<Kind, number>
  restarts: number
  dots: Dot[]
  life: Span[]
  readiness: Span[]
  events: LogEntry[]
  nextEvent: number
}

const START: Sim = {
  t: 0,
  fault: 'none',
  startedAt: 0,
  restartAt: 0,
  booted: false,
  started: false,
  ready: false,
  fails: { startup: 0, liveness: 0, readiness: 0 },
  restarts: 0,
  dots: [],
  life: [{ from: 0, to: null, kind: 'booting' }],
  readiness: [],
  events: [],
  nextEvent: 0,
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, at: `${sim.t}s`, text, tone }, ...sim.events].slice(0, 5), nextEvent: sim.nextEvent + 1 }
}

const close = (spans: Span[], t: number) => spans.map((x) => (x.to === null ? { ...x, to: t } : x))

function setLife(sim: Sim, kind: Span['kind']): Sim {
  return { ...sim, life: [...close(sim.life, sim.t), { from: sim.t, to: null, kind }] }
}

function setReady(sim: Sim, ready: boolean): Sim {
  if (ready === sim.ready) return sim
  return { ...sim, ready, readiness: ready ? [...sim.readiness, { from: sim.t, to: null, kind: 'ready' }] : close(sim.readiness, sim.t) }
}

function tick(sim: Sim, boot: number, useStartup: boolean): Sim {
  const keep = sim.t - WINDOW - 5
  let s: Sim = {
    ...sim,
    t: sim.t + 1,
    dots: sim.dots.filter((d) => d.t > keep),
    life: sim.life.filter((x) => x.to === null || x.to > keep),
    readiness: sim.readiness.filter((x) => x.to === null || x.to > keep),
  }

  if (s.startedAt === null) {
    if (s.t < s.restartAt) return s
    s = setLife({ ...s, startedAt: s.t, booted: false, started: false, fails: { startup: 0, liveness: 0, readiness: 0 } }, 'booting')
    return log(s, `Started container app (restart ${s.restarts})`)
  }

  const age = s.t - s.startedAt
  if (!s.booted && age >= boot) s = setLife({ ...s, booted: true }, 'running')
  const healthz = s.booted && s.fault !== 'deadlock'
  const readyz = healthz && s.fault !== 'dependency'

  const probe = (kind: Kind, ok: boolean) => {
    const fails = ok ? 0 : s.fails[kind] + 1
    s = { ...s, dots: [...s.dots, { t: s.t, kind, ok }], fails: { ...s.fails, [kind]: fails } }
    return fails
  }
  const due = (kind: Kind) => age > 0 && age % PROBES[kind].period === 0

  const kill = (why: string) => {
    s = log(setReady(s, false), why, 'bad')
    // Restarting clears a deadlock; it can't bring back a missing database.
    const wait = Math.min(4 * 2 ** s.restarts, 16)
    s = setLife({ ...s, fault: s.fault === 'deadlock' ? 'none' : s.fault, startedAt: null, restarts: s.restarts + 1, restartAt: s.t + wait }, 'restarting')
    if (s.restarts > 1) s = log(s, `Back-off restarting failed container app`, 'warn')
  }

  if (useStartup && !s.started) {
    if (due('startup')) {
      const fails = probe('startup', healthz)
      if (healthz) s = log({ ...s, started: true }, 'Startup probe passed: liveness and readiness probes start now', 'good')
      else if (fails >= PROBES.startup.failureThreshold) kill(`Container app failed startup probe ${fails} times, will be restarted`)
    }
    return s
  }

  if (due('liveness')) {
    const fails = probe('liveness', healthz)
    if (fails >= PROBES.liveness.failureThreshold) {
      kill('Container app failed liveness probe, will be restarted')
      return s
    }
  }
  if (due('readiness')) {
    const fails = probe('readiness', readyz)
    if (readyz && !s.ready) s = log(setReady(s, true), 'Readiness probe passed: pod added to the Service endpoints', 'good')
    if (!readyz && s.ready && fails >= PROBES.readiness.failureThreshold) s = log(setReady(s, false), 'Readiness probe failed: pod removed from the Service endpoints', 'warn')
  }
  return s
}

const ROWS: { kind: Kind | 'container' | 'ready'; label: string }[] = [
  { kind: 'startup', label: 'startupProbe' },
  { kind: 'liveness', label: 'livenessProbe' },
  { kind: 'readiness', label: 'readinessProbe' },
  { kind: 'container', label: 'container' },
  { kind: 'ready', label: 'Ready' },
]

/**
 * A container's first minute, with its three probes firing on their own schedules. Make the app slow to start,
 * deadlock it, or take its database away, and see which probe notices and what the kubelet does about it.
 */
export function ProbeTimeline() {
  const [boot, setBoot] = useState<5 | 25>(25)
  const [useStartup, setUseStartup] = useState(true)
  const [sim, setSim] = useState(START)
  const [paused, setPaused] = useState(false)
  const [chartRef, width] = useWidth<HTMLDivElement>()

  useInterval(() => setSim((s) => tick(s, boot, useStartup)), paused ? null : TICK_MS)

  const restart = (b = boot, st = useStartup) => {
    setBoot(b)
    setUseStartup(st)
    setSim(START)
  }

  // Wide screens put labels beside the rails; phones put them above and show the last 30 seconds.
  const narrow = width < 480
  const label = narrow ? 0 : 112
  const win = narrow ? 30 : WINDOW
  const top = narrow ? 24 : 16
  const gap = narrow ? 34 : 27
  const H = top + gap * 4 + 14
  const plot = width - label
  const px = plot / win
  const yRow = (i: number) => top + gap * i
  const shift = Math.max(0, sim.t - win + 3) * px
  const x = (t: number) => t * px - shift
  const fault = sim.fault
  const setFault = (f: Fault) => setSim((s) => ({ ...s, fault: f }))
  const state = sim.startedAt === null ? 'restarting' : sim.booted ? 'running' : 'starting'
  const status = sim.startedAt === null ? (sim.restarts > 1 ? 'CrashLoopBackOff' : 'Restarting') : 'Running'

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Segment label="app starts in" value={boot} options={[5, 25] as const} onChange={(b) => restart(b)} format={(b) => `${b}s`} />
        <Segment label="startup probe" value={useStartup ? 'on' : 'off'} options={['on', 'off'] as const} onChange={(v) => restart(boot, v === 'on')} />
      </div>

      <div className="res-chart res-probes" ref={chartRef}>
        <svg className="dg-svg" viewBox={`0 0 ${width} ${H}`} role="img" aria-label={`Probe timeline at ${sim.t} seconds: container ${state}, ${sim.ready ? 'ready' : 'not ready'}`}>
          {ROWS.map((r, i) => (
            <g key={r.kind}>
              <text
                className={`res-probe-label${useStartup || r.kind !== 'startup' ? '' : ' is-off'}`}
                x={narrow ? 0 : label - 8}
                y={narrow ? yRow(i) - 12 : yRow(i) + 4}
                textAnchor={narrow ? 'start' : 'end'}
              >
                {r.label}
              </text>
              {i < 3 && <line className="res-probe-rail" x1={label} x2={width} y1={yRow(i)} y2={yRow(i)} />}
            </g>
          ))}
          <clipPath id="res-probe-clip">
            <rect x={0} y={0} width={plot} height={H} />
          </clipPath>
          <g transform={`translate(${label} 0)`} clipPath="url(#res-probe-clip)">
            {[...sim.life, ...sim.readiness].map((sp, i) => {
              const from = Math.max(0, x(sp.from))
              const to = x(sp.to ?? sim.t + 1)
              if (to <= 0) return null
              return <rect key={`${sp.kind}-${sp.from}-${i}`} className={`res-span is-${sp.kind}`} x={from} y={yRow(sp.kind === 'ready' ? 4 : 3) - 8} width={Math.max(0, to - from)} height={16} rx={3} />
            })}
            <AnimatePresence initial={false}>
              {sim.dots.map((d) => (
                <motion.circle
                  key={`${d.kind}-${d.t}`}
                  className={`res-dot${d.ok ? ' is-ok' : ' is-fail'}`}
                  cx={x(d.t)}
                  cy={yRow(ROWS.findIndex((r) => r.kind === d.kind))}
                  initial={{ r: 0 }}
                  animate={{ r: 4.5 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                />
              ))}
            </AnimatePresence>
            <line className="res-now" x1={x(sim.t)} x2={x(sim.t)} y1={2} y2={H - 2} />
          </g>
        </svg>
        <div className="res-legend">
          <span className="is-ok">probe passed</span>
          <span className="is-fail">probe failed</span>
          <span className="is-booting">starting</span>
          <span className="is-running">running</span>
          <span className="is-restarting">restarting</span>
        </div>
      </div>

      <div className={`res-status${status === 'Running' ? '' : ' is-bad'}`} aria-live="polite">
        <span className="res-prompt">$ kubectl get pod app</span>
        <span className="res-table">
          <span>NAME</span>
          <span>READY</span>
          <span>STATUS</span>
          <span>RESTARTS</span>
          <span>app</span>
          <span>{sim.ready ? '1/1' : '0/1'}</span>
          <span className="res-state">{status}</span>
          <span>{sim.restarts}</span>
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" className={fault === 'deadlock' ? 'is-bad' : undefined} aria-pressed={fault === 'deadlock'} onClick={() => setFault(fault === 'deadlock' ? 'none' : 'deadlock')}>
          {fault === 'deadlock' ? 'Undeadlock' : 'Deadlock the app'}
        </button>
        <button type="button" className={fault === 'dependency' ? 'is-bad' : undefined} aria-pressed={fault === 'dependency'} onClick={() => setFault(fault === 'dependency' ? 'none' : 'dependency')}>
          {fault === 'dependency' ? 'Bring the database back' : 'Take the database away'}
        </button>
        <span className="res-push">
          <button type="button" className="is-quiet" aria-pressed={paused} onClick={() => setPaused(!paused)}>
            {paused ? 'Play' : 'Pause'}
          </button>
          <button type="button" className="is-quiet" onClick={() => restart()}>
            Start over
          </button>
        </span>
      </div>

      <EventLog events={sim.events} empty="The container is starting. Watch the startup probe until the app is up." />
    </div>
  )
}
