import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment, useInterval } from './ui'

type Policy = 'Allow' | 'Forbid' | 'Replace'
type Deadline = 'unset' | '20s'

interface Run {
  /** The schedule time this Job belongs to. */
  tick: number
  start: number
  end: number
  lane: number
  replaced: boolean
}

const PERIOD = 60
const TICKS = Array.from({ length: 10 }, (_, i) => i * PERIOD)
// How long each scheduled run takes, in seconds. Some runs outlast the minute between schedules.
const DURATIONS = [45, 130, 40, 95, 50, 170, 35, 55, 80, 40]
const SPAN = 660
const SPEED = 6

/** Works out which runs start, late or on time, and which get skipped or replaced, for a schedule of every minute. */
function plan(policy: Policy, deadline: Deadline) {
  const runs: Run[] = []
  const skipped: number[] = []
  if (policy === 'Allow') {
    const laneEnds: number[] = []
    TICKS.forEach((t, i) => {
      let lane = laneEnds.findIndex((end) => end <= t)
      if (lane < 0) lane = laneEnds.length
      laneEnds[lane] = t + DURATIONS[i]
      runs.push({ tick: t, start: t, end: t + DURATIONS[i], lane, replaced: false })
    })
    return { runs, skipped }
  }
  if (policy === 'Replace') {
    TICKS.forEach((t, i) => {
      const last = runs[runs.length - 1]
      if (last && last.end > t) {
        last.end = t
        last.replaced = true
      }
      runs.push({ tick: t, start: t, end: t + DURATIONS[i], lane: 0, replaced: false })
    })
    return { runs, skipped }
  }
  // Forbid: while a run is active, schedules are missed. When it ends, the most recent missed schedule starts late,
  // unless startingDeadlineSeconds has passed. Older missed schedules never run.
  let busyUntil = 0
  let pending: number | null = null
  const limit = deadline === 'unset' ? Infinity : 20
  const startPending = (at: number) => {
    if (pending === null) return
    if (at - pending <= limit) {
      const i = pending / PERIOD
      runs.push({ tick: pending, start: at, end: at + DURATIONS[i], lane: 0, replaced: false })
      busyUntil = at + DURATIONS[i]
    } else skipped.push(pending)
    pending = null
  }
  for (const t of TICKS) {
    while (pending !== null && busyUntil <= t) startPending(busyUntil)
    if (busyUntil > t) {
      if (pending !== null) skipped.push(pending)
      pending = t
      continue
    }
    const i = t / PERIOD
    runs.push({ tick: t, start: t, end: t + DURATIONS[i], lane: 0, replaced: false })
    busyUntil = t + DURATIONS[i]
  }
  while (pending !== null) startPending(busyUntil)
  return { runs, skipped }
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
const pct = (s: number) => `${(s / SPAN) * 100}%`

/**
 * Ten minutes of a CronJob that runs every minute, with runs that sometimes take longer than a minute. Switch
 * concurrencyPolicy to see overlapping, skipped, late and replaced Jobs. Lessons use it as <CronJobPolicy />.
 */
export function CronJobPolicy() {
  const [policy, setPolicy] = useState<Policy>('Allow')
  const [deadline, setDeadline] = useState<Deadline>('unset')
  const [now, setNow] = useState(SPAN)
  const playing = now < SPAN
  useInterval(() => setNow((n) => Math.min(SPAN, n + SPEED)), playing ? 100 : null)

  const { runs, skipped } = plan(policy, deadline)
  const lanes = Math.max(1, ...runs.map((r) => r.lane + 1))
  const seen = (s: number) => s <= now

  return (
    <div className="dg wl">
      <div className="dg-controls">
        <Segment label="concurrencyPolicy" value={policy} options={['Allow', 'Forbid', 'Replace'] as const} onChange={setPolicy} />
        {policy === 'Forbid' && <Segment label="startingDeadlineSeconds" value={deadline} options={['unset', '20s'] as const} onChange={setDeadline} />}
      </div>

      <div className="wl-timeline wl-cron">
        <div className="wl-row is-schedule">
          <span className="wl-row-label">cron</span>
          <div className="wl-track">
            {TICKS.map((t) => (
              <span key={t} className={`wl-tick${skipped.includes(t) ? ' is-skipped' : ''}${seen(t) ? ' is-seen' : ''}`} style={{ left: pct(t) }} title={skipped.includes(t) ? `${clock(t)} skipped` : clock(t)} />
            ))}
          </div>
        </div>
        {Array.from({ length: lanes }, (_, lane) => (
          <div key={`${policy}-${lane}`} className="wl-row">
            <span className="wl-row-label">{lane === 0 ? 'jobs' : ''}</span>
            <div className="wl-track">
              {runs
                .filter((r) => r.lane === lane && seen(r.start))
                .map((r) => [
                  r.start > r.tick && <span key={`late-${r.tick}`} className="wl-latebar" style={{ left: pct(r.tick), width: pct(r.start - r.tick) }} />,
                  <motion.span
                    key={`${policy}-${deadline}-${r.tick}`}
                    className={`wl-bar ${r.replaced ? 'is-killed' : r.end > now ? 'is-running' : 'is-succeeded'}`}
                    style={{ left: pct(r.start), width: pct(Math.min(r.end, now) - r.start) }}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    title={`Job for ${clock(r.tick)}: ${clock(r.start)} to ${clock(r.end)}${r.replaced ? ', replaced' : ''}`}
                  />,
                ])}
            </div>
          </div>
        ))}
        <div className="wl-row is-axis">
          <span className="wl-row-label" />
          <div className="wl-track">
            {[0, 180, 360, 540].map((t) => (
              <span key={t} style={{ left: pct(t) }}>
                {clock(t)}
              </span>
            ))}
            {playing && <span className="wl-now" style={{ left: pct(now) }} />}
          </div>
        </div>
      </div>

      <p className="dg-note wl-cron-note">
        {policy === 'Allow' && `${runs.length} Jobs, up to ${lanes} at once. Slow runs pile up next to new ones.`}
        {policy === 'Forbid' &&
          `${runs.length} Jobs, never two at once. ${skipped.length} schedules skipped. ${
            deadline === 'unset' ? 'With no deadline, the latest missed schedule starts as soon as the previous run ends.' : 'A missed schedule more than 20s late is skipped instead.'
          }`}
        {policy === 'Replace' && `${runs.length} Jobs. ${runs.filter((r) => r.replaced).length} were stopped part-way when the next schedule replaced them.`}
      </p>

      <div className="dg-actions">
        <button type="button" onClick={() => setNow(0)} disabled={playing}>
          Play ten minutes
        </button>
        <span className="wl-legend">
          <span className="is-ok">finished</span>
          <span className="is-killed">replaced</span>
          <span className="is-late">started late</span>
          <span className="is-skip">skipped</span>
        </span>
      </div>
    </div>
  )
}
