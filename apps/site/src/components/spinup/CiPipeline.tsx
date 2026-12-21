import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

interface Stage {
  id: string
  label: string
  /** Simulated seconds. Illustrative, not measured. */
  secs: number
  /** Runs only when an earlier stage failed. */
  onFail?: boolean
  /** Runs whatever happened before. */
  always?: boolean
  cluster?: 'up' | 'down'
}

const STAGES: Stage[] = [
  { id: 'checkout', label: 'checkout', secs: 5 },
  { id: 'build', label: 'build image', secs: 30 },
  { id: 'create', label: 'create cluster', secs: 40, cluster: 'up' },
  { id: 'load', label: 'load image', secs: 8 },
  { id: 'deploy', label: 'deploy + wait', secs: 25 },
  { id: 'test', label: 'run tests', secs: 35 },
  { id: 'logs', label: 'export logs', secs: 8, onFail: true },
  { id: 'delete', label: 'delete cluster', secs: 4, always: true, cluster: 'down' },
]

const VERSIONS = ['v1.35', 'v1.36', 'v1.37']
const SPEED = 22

type LaneStatus = 'queued' | 'running' | 'passed' | 'failed'

interface Lane {
  version: string
  /** Stages this lane runs, in order, given whether its tests fail. */
  plan: Stage[]
  fails: boolean
}

function lanePlan(fails: boolean): Stage[] {
  return STAGES.filter((s) => !s.onFail || fails)
}

/** Where a lane is at simulated time t. */
function laneAt(lane: Lane, t: number) {
  let start = 0
  for (const s of lane.plan) {
    if (t < start + s.secs) return { stage: s, into: t - start, done: false }
    start += s.secs
  }
  return { stage: null, into: 0, done: true }
}

const total = (plan: Stage[]) => plan.reduce((n, s) => n + s.secs, 0)
const fmt = (secs: number) => `${Math.floor(secs / 60)}m ${String(Math.round(secs % 60)).padStart(2, '0')}s`

/**
 * A CI workflow that tests against throwaway clusters. Each matrix job gets its own runner, creates a kind cluster
 * with that Kubernetes version, tests, and deletes it. Make a test fail to see logs exported before cleanup.
 */
export function CiPipeline() {
  const [matrix, setMatrix] = useState(3)
  const [breakOld, setBreakOld] = useState(true)
  const [t, setT] = useState(0)
  const [running, setRunning] = useState(false)
  const raf = useRef(0)

  const lanes: Lane[] = VERSIONS.slice(VERSIONS.length - matrix).map((version) => {
    const fails = breakOld && version === 'v1.35'
    return { version, fails, plan: lanePlan(fails) }
  })
  const end = Math.max(...lanes.map((l) => total(l.plan)))
  const runnerSecs = lanes.reduce((n, l) => n + Math.min(t, total(l.plan)), 0)

  useEffect(() => {
    if (!running) return
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000) * SPEED
      last = now
      setT((x) => Math.min(end, x + dt))
      raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf.current)
  }, [running, end])

  useEffect(() => {
    if (running && t >= end) setRunning(false)
  }, [running, t, end])

  const run = () => {
    setT(0)
    setRunning(true)
  }
  const change = (fn: () => void) => {
    fn()
    setRunning(false)
    setT(0)
  }

  const finished = t >= end && t > 0
  const anyFail = lanes.some((l) => l.fails)

  return (
    <div className="dg sp sp-ci">
      <div className="dg-controls">
        <div className="dg-field">
          <span>matrix</span>
          <span className="dg-segment" role="radiogroup" aria-label="Kubernetes versions to test">
            {[1, 3].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={matrix === n} className={matrix === n ? 'is-on' : undefined} onClick={() => change(() => setMatrix(n))}>
                {n === 1 ? 'v1.37 only' : '3 versions'}
              </button>
            ))}
          </span>
        </div>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={breakOld} onChange={(e) => change(() => setBreakOld(e.target.checked))} />
          A test fails on v1.35
        </label>
      </div>

      <div className="sp-ci-lanes">
        {lanes.map((lane) => {
          const at = laneAt(lane, t)
          const status: LaneStatus = t === 0 ? 'queued' : !at.done ? 'running' : lane.fails ? 'failed' : 'passed'
          const failedYet = lane.fails && t >= total(lane.plan.slice(0, lane.plan.findIndex((s) => s.id === 'test') + 1))
          const created = total(lane.plan.slice(0, lane.plan.findIndex((s) => s.id === 'create')))
          const deleted = total(lane.plan.slice(0, lane.plan.findIndex((s) => s.id === 'delete') + 1))
          const clusterUp = t > created && t < deleted
          const width = (secs: number) => `${(secs / end) * 100}%`
          let start = 0
          return (
            <section key={lane.version} className={`sp-lane is-${status}`} aria-label={`Job for Kubernetes ${lane.version}`}>
              <div className="sp-lane-head">
                <span className="sp-node-name">test ({lane.version})</span>
                <span className={`sp-cluster-flag${clusterUp ? ' is-up' : ''}`}>
                  <motion.span className="sp-cluster-dot" animate={{ scale: clusterUp ? 1 : 0.4, opacity: clusterUp ? 1 : 0.3 }} />
                  {clusterUp ? 'kind cluster up' : t >= deleted ? 'cluster deleted' : 'no cluster'}
                </span>
                <span className={`sp-lane-status is-${failedYet && status === 'running' ? 'failed' : status}`}>
                  {failedYet && status === 'running' ? 'failing' : status}
                </span>
              </div>
              <div className="sp-bar" aria-hidden>
                {lane.plan.map((s) => {
                  const left = start
                  start += s.secs
                  const fill = Math.max(0, Math.min(1, (t - left) / s.secs))
                  const red = failedYet && (s.id === 'test' || s.onFail)
                  return (
                    <span key={s.id} className={`sp-seg is-${s.id}${red ? ' is-red' : ''}`} style={{ width: width(s.secs) }} title={s.label}>
                      <span className="sp-seg-fill" style={{ transform: `scaleX(${fill})` }} />
                    </span>
                  )
                })}
              </div>
              <div className="sp-lane-now">
                {status === 'queued'
                  ? 'waiting for a runner'
                  : at.done
                    ? lane.fails
                      ? 'logs uploaded, cluster deleted, job failed'
                      : 'cluster deleted, job passed'
                    : at.stage!.label + (at.stage!.id === 'create' ? ` · node image ${lane.version}` : '')}
              </div>
            </section>
          )
        })}
      </div>

      <div className="sp-legend" aria-hidden>
        {STAGES.map((s) => (
          <span key={s.id}>
            <i className={`sp-seg is-${s.id}${s.onFail ? ' is-red' : ''}`} />
            {s.label}
          </span>
        ))}
      </div>

      <div className="sp-ci-foot">
        <div className="sp-stat">
          <span className="sp-caption">wall clock</span>
          <strong>{fmt(Math.min(t, end))}</strong>
        </div>
        <div className="sp-stat">
          <span className="sp-caption">runner time</span>
          <strong>{fmt(runnerSecs)}</strong>
        </div>
        <div className="dg-actions">
          <button type="button" disabled={running} onClick={run}>
            {finished ? 'Run again' : 'Run workflow'}
          </button>
        </div>
      </div>
      <p className="dg-note" aria-live="polite">
        {!finished
          ? matrix > 1
            ? 'Each version runs as its own job on its own runner, in parallel.'
            : 'One job, one runner, one cluster.'
          : anyFail
            ? 'The v1.35 job failed, but it still exported the cluster’s logs and deleted the cluster. With fail-fast off, the other jobs carried on: each had a cluster of its own.'
            : `Passed. ${matrix > 1 ? 'Three versions took about as long as one, but used three times the runner time.' : 'Nothing is left running when the job ends.'}`}
      </p>
    </div>
  )
}
