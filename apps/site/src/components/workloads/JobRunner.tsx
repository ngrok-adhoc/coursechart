import { motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, Stepper, suffix, useInterval } from './ui'

type Mode = 'NonIndexed' | 'Indexed'
type Outcome = 'running' | 'succeeded' | 'failed' | 'killed'

interface Pod {
  id: string
  lane: number
  index: number | null
  start: number
  end: number
  outcome: Outcome
  /** Whether this pod's work will exit non-zero, decided when it starts. */
  doomed: boolean
}

interface Config {
  completions: number
  parallelism: number
  backoffLimit: number
  failRate: number
  mode: Mode
}

interface Sim {
  t: number
  pods: Pod[]
  succeeded: number
  failed: number
  /** Failures since the last success, which set the back-off. */
  streak: number
  /** No new pod starts before this time: the Job controller's back-off after a failure. */
  holdUntil: number
  backoffs: { from: number; to: number }[]
  phase: 'Running' | 'Complete' | 'Failed'
  events: LogEntry[]
  nextEvent: number
  seed: number
}

const TICK_MS = 120
const MAX_BACKOFF = 600

/** A small seeded random generator, so one run can be replayed exactly. */
function rand(seed: number) {
  let t = (seed + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function initial(seed = Math.floor(Math.random() * 1e9)): Sim {
  return { t: 0, pods: [], succeeded: 0, failed: 0, streak: 0, holdUntil: 0, backoffs: [], phase: 'Running', events: [], nextEvent: 0, seed }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, at: `${Math.round(sim.t)}s`, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

function doneIndexes(sim: Sim) {
  return new Set(sim.pods.filter((p) => p.outcome === 'succeeded').map((p) => p.index))
}

/** Advance the Job by a few simulated seconds: finish pods, count failures against backoffLimit, and start pods into free slots. */
function tick(sim: Sim, cfg: Config): Sim {
  if (sim.phase !== 'Running') return sim
  const running = sim.pods.filter((p) => p.outcome === 'running')
  // Skip ahead faster while nothing runs and the controller waits out a back-off.
  const dt = running.length === 0 && sim.holdUntil > sim.t ? 10 : 2
  let next: Sim = { ...sim, t: sim.t + dt }

  for (const pod of running) {
    if (pod.end > next.t) continue
    const outcome = pod.doomed ? 'failed' : 'succeeded'
    next = { ...next, pods: next.pods.map((p) => (p.id === pod.id ? { ...p, outcome } : p)) }
    const label = pod.index === null ? pod.id : `${pod.id} (index ${pod.index})`
    if (outcome === 'succeeded') {
      next = log({ ...next, succeeded: next.succeeded + 1, streak: 0 }, `Pod ${label} succeeded`, 'good')
      continue
    }
    const failed = next.failed + 1
    next = log({ ...next, failed }, `Pod ${label} failed, exit code 1`, 'bad')
    if (failed > cfg.backoffLimit) {
      next = {
        ...next,
        phase: 'Failed',
        pods: next.pods.map((p) => (p.outcome === 'running' ? { ...p, outcome: 'killed', end: next.t } : p)),
      }
      return log(next, `Job failed: BackoffLimitExceeded (${failed} failures, backoffLimit ${cfg.backoffLimit})`, 'bad')
    }
    const streak = next.streak + 1
    const delay = Math.min(10 * 2 ** (streak - 1), MAX_BACKOFF)
    next = { ...next, streak, holdUntil: next.t + delay, backoffs: [...next.backoffs, { from: next.t, to: next.t + delay }] }
    next = log(next, `Back-off ${delay}s before the next pod`, 'warn')
  }

  const done = doneIndexes(next)
  const complete = cfg.mode === 'Indexed' ? done.size >= cfg.completions : next.succeeded >= cfg.completions
  if (complete) return log({ ...next, phase: 'Complete' }, `Job completed: ${cfg.completions} of ${cfg.completions} succeeded`, 'good')
  if (next.t < next.holdUntil) return next

  const active = next.pods.filter((p) => p.outcome === 'running')
  const remaining = cfg.mode === 'Indexed' ? cfg.completions - done.size - active.length : cfg.completions - next.succeeded - active.length
  const open = Math.min(cfg.parallelism - active.length, remaining)
  const busy = new Set(active.map((p) => p.lane))
  const taken = new Set(active.map((p) => p.index))
  let seed = next.seed
  for (let i = 0; i < open; i++) {
    const lane = [...Array(cfg.parallelism).keys()].find((l) => !busy.has(l))!
    busy.add(lane)
    let index: number | null = null
    if (cfg.mode === 'Indexed') {
      index = [...Array(cfg.completions).keys()].find((k) => !done.has(k) && !taken.has(k))!
      taken.add(index)
    }
    const duration = 18 + Math.floor(rand(seed++) * 22)
    const doomed = rand(seed++) < cfg.failRate
    const pod: Pod = { id: `batch-${suffix()}`, lane, index, start: next.t, end: next.t + duration, outcome: 'running', doomed }
    next = { ...next, pods: [...next.pods, pod] }
  }
  return { ...next, seed }
}

/**
 * A Job running on a timeline: set completions, parallelism and backoffLimit, make pods fail, and watch slots fill, retries
 * back off and the Job complete or fail. Lessons use it as <JobRunner />.
 */
export function JobRunner() {
  const [cfg, setCfg] = useState<Config>({ completions: 6, parallelism: 2, backoffLimit: 4, failRate: 0.25, mode: 'NonIndexed' })
  const [sim, setSim] = useState(() => initial())
  const [playing, setPlaying] = useState(false)

  useInterval(() => setSim((s) => tick(s, cfg)), playing && sim.phase === 'Running' ? TICK_MS : null)

  const change = (patch: Partial<Config>) => {
    setCfg({ ...cfg, ...patch })
    setSim(initial())
    setPlaying(false)
  }

  const span = Math.max(160, Math.ceil((sim.t * 1.08) / 40) * 40)
  const x = (t: number) => `${(Math.min(t, sim.t) / span) * 100}%`
  const w = (a: number, b: number) => `${((Math.min(b, sim.t) - a) / span) * 100}%`
  const done = doneIndexes(sim)
  const running = sim.pods.filter((p) => p.outcome === 'running')
  const ticks = Array.from({ length: Math.floor(span / 40) + 1 }, (_, i) => i * 40)
  const started = sim.t > 0

  return (
    <div className="dg wl">
      <div className="dg-controls">
        <Stepper label="completions" value={cfg.completions} min={1} max={10} onChange={(completions) => change({ completions })} />
        <Stepper label="parallelism" value={cfg.parallelism} min={1} max={5} onChange={(parallelism) => change({ parallelism })} />
        <Stepper label="backoffLimit" value={cfg.backoffLimit} min={0} max={6} onChange={(backoffLimit) => change({ backoffLimit })} />
      </div>
      <div className="dg-controls">
        <Segment label="completionMode" value={cfg.mode} options={['NonIndexed', 'Indexed'] as const} onChange={(mode) => change({ mode })} />
        <Segment label="pods fail" value={cfg.failRate} options={[0, 0.25, 0.5] as const} format={(v) => `${v * 100}%`} onChange={(failRate) => change({ failRate })} />
      </div>

      <div className="wl-jobhead">
        <span className={`wl-phase is-${sim.phase.toLowerCase()}`}>{started ? sim.phase : 'Not started'}</span>
        <span>
          succeeded <b>{cfg.mode === 'Indexed' ? done.size : sim.succeeded}</b>/{cfg.completions}
        </span>
        <span>
          active <b>{running.length}</b>
        </span>
        <span className="wl-budget" aria-label={`${sim.failed} failures, backoffLimit ${cfg.backoffLimit}`}>
          failed
          {Array.from({ length: cfg.backoffLimit + 1 }, (_, i) => (
            <span key={i} className={`wl-budget-cell${i < sim.failed ? ' is-used' : ''}${i === cfg.backoffLimit ? ' is-last' : ''}`} title={i === cfg.backoffLimit ? 'This failure fails the Job' : `Retry ${i + 1}`} />
          ))}
        </span>
      </div>

      <div className="wl-slots" style={{ gridTemplateColumns: `repeat(${cfg.completions}, 1fr)` }}>
        {Array.from({ length: cfg.completions }, (_, i) => {
          const ok = cfg.mode === 'Indexed' ? done.has(i) : i < sim.succeeded
          const live = cfg.mode === 'Indexed' ? running.some((p) => p.index === i) : i >= sim.succeeded && i < sim.succeeded + running.length
          const fails = cfg.mode === 'Indexed' ? sim.pods.filter((p) => p.index === i && p.outcome === 'failed').length : 0
          return (
            <motion.span key={i} className={`wl-slot${ok ? ' is-done' : live ? ' is-live' : ''}`} animate={ok ? { scale: [1, 1.12, 1] } : { scale: 1 }}>
              {cfg.mode === 'Indexed' ? i : ok ? '✓' : ''}
              {fails > 0 && <i aria-label={`${fails} failed`}>{'×'.repeat(fails)}</i>}
            </motion.span>
          )
        })}
      </div>

      <div className="wl-timeline" aria-label="Pods over time">
        {Array.from({ length: cfg.parallelism }, (_, lane) => (
          <div key={lane} className="wl-row">
            <span className="wl-row-label">slot {lane + 1}</span>
            <div className="wl-track">
              {sim.pods
                .filter((p) => p.lane === lane)
                .map((p) => (
                  <motion.span
                    key={p.id}
                    className={`wl-bar is-${p.outcome}`}
                    style={{ left: x(p.start), width: w(p.start, p.end) }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    title={`${p.id}: ${p.outcome}`}
                  >
                    {p.index !== null && <span>{p.index}</span>}
                  </motion.span>
                ))}
            </div>
          </div>
        ))}
        <div className="wl-row is-backoff">
          <span className="wl-row-label">back-off</span>
          <div className="wl-track">
            {sim.backoffs.map((b, i) => (
              <span key={i} className="wl-wait" style={{ left: x(b.from), width: w(b.from, b.to) }} />
            ))}
          </div>
        </div>
        <div className="wl-row is-axis">
          <span className="wl-row-label" />
          <div className="wl-track">
            {ticks.map((t) => (
              <span key={t} style={{ left: `${(t / span) * 100}%` }}>
                {t}s
              </span>
            ))}
            <span className="wl-now" style={{ left: x(sim.t) }} />
          </div>
        </div>
      </div>

      <div className="dg-actions">
        {sim.phase === 'Running' ? (
          <button type="button" onClick={() => setPlaying(!playing)}>
            {playing ? 'Pause' : started ? 'Resume' : 'Run the Job'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setSim(initial())
              setPlaying(true)
            }}
          >
            Run it again
          </button>
        )}
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setSim(initial())
            setPlaying(false)
          }}
        >
          Reset
        </button>
      </div>

      <EventLog events={sim.events} empty="Run the Job. Each slot runs one pod at a time, up to parallelism." />
    </div>
  )
}
