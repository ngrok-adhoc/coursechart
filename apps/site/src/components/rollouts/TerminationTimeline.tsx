import { motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'

type Grace = 10 | 30
type Hook = 'none' | 'sleep 5' | 'sleep 15'
type App = 'drains' | 'dies at once' | 'ignores it'
type Outcome = 'ok' | 'refused' | 'cut'

interface Request {
  id: number
  at: number
  dur: number
}

/** The timeline starts a few seconds before the delete so there is traffic in flight. */
const START = -3
/** How long kube-proxy and load balancers keep sending new requests after the delete. It varies in real clusters. */
const PROPAGATION = 2
/** After this many seconds the axis compresses, so the long tail of a 30 second grace period still fits. */
const BREAK = 8
const POD = 'web-7d9cf6b4c8-x2k4q'

/** A fixed, repeatable stream of short requests, plus one slow upload that runs for 13 seconds. */
const REQUESTS: Request[] = (() => {
  const out: Request[] = []
  let seed = 11
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let id = 0
  for (let t = START + 0.2; t < PROPAGATION; t += 0.42 + rnd() * 0.3) out.push({ id: id++, at: t, dur: 0.6 + rnd() * 1.9 })
  out.push({ id: id++, at: -2.6, dur: 13 })
  return out.sort((a, b) => a.at - b.at)
})()

/** Stacks request bars into rows so none overlap. */
const ROWS: Map<number, number> = (() => {
  const ends: number[] = []
  const rows = new Map<number, number>()
  for (const r of REQUESTS) {
    let row = ends.findIndex((end) => end + 0.15 < r.at)
    if (row === -1) row = ends.length
    ends[row] = r.at + r.dur
    rows.set(r.id, row)
  }
  return rows
})()
const ROW_COUNT = Math.max(...ROWS.values()) + 1

interface Plan {
  hookFor: number
  termAt: number | null
  killAt: number
  closeAt: number
  exitAt: number
  code: number
  killed: boolean
  goneAt: number
  end: number
  outcomes: Map<number, { outcome: Outcome; end: number }>
  events: { at: number; text: string; tone?: LogEntry['tone'] }[]
}

/** Works out the whole shutdown up front, the way the kubelet's rules play it out. */
function plan(grace: Grace, hook: Hook, app: App): Plan {
  const sleep = hook === 'none' ? 0 : Number(hook.split(' ')[1])
  const overrun = sleep > grace
  // A preStop hook still running at the deadline gets one 2 second extension, then everything is killed.
  const killAt = overrun ? grace + 2 : grace
  const termAt = overrun ? null : sleep
  const sees = termAt !== null && app !== 'ignores it'

  let exitAt: number
  if (!sees) exitAt = killAt
  else if (app === 'dies at once') exitAt = termAt + 0.2
  else {
    const inflight = REQUESTS.filter((r) => r.at < termAt && r.at + r.dur > termAt)
    exitAt = Math.max(termAt, ...inflight.map((r) => r.at + r.dur)) + 0.3
  }
  const killed = exitAt >= killAt
  if (killed) exitAt = killAt
  const code = killed ? 137 : app === 'dies at once' ? 143 : 0
  const closeAt = Math.min(sees ? termAt : Infinity, exitAt)
  const goneAt = exitAt + 0.6

  const outcomes = new Map<number, { outcome: Outcome; end: number }>()
  for (const r of REQUESTS) {
    if (r.at >= closeAt) outcomes.set(r.id, { outcome: 'refused', end: r.at + 0.12 })
    else if (r.at + r.dur > exitAt) outcomes.set(r.id, { outcome: 'cut', end: exitAt })
    else outcomes.set(r.id, { outcome: 'ok', end: r.at + r.dur })
  }

  const events: Plan['events'] = [
    { at: 0, text: `kubectl delete pod: deletionTimestamp set, grace period ${grace}s` },
    { at: 0.05, text: 'EndpointSlice: endpoint now ready=false, terminating=true' },
  ]
  if (sleep) events.push({ at: 0.1, text: `kubelet: running preStop hook (sleep ${sleep}s)` })
  events.push({ at: PROPAGATION, text: 'kube-proxy and load balancer: no more new requests to this pod' })
  if (overrun) {
    events.push({ at: grace, text: 'kubelet: preStop still running at the deadline, extending by 2s', tone: 'warn' })
  }
  if (termAt !== null) {
    events.push({
      at: termAt,
      text: app === 'ignores it' ? 'kubelet: SIGTERM sent to PID 1, which ignores it' : 'kubelet: SIGTERM sent to PID 1',
      tone: app === 'ignores it' ? 'warn' : undefined,
    })
  }
  if (killed) events.push({ at: killAt, text: 'kubelet: grace period over, SIGKILL', tone: 'bad' })
  else events.push({ at: exitAt, text: `container exited with code ${code}`, tone: code === 0 ? 'good' : 'warn' })
  const lost = [...outcomes.values()].filter((o) => o.outcome !== 'ok').length
  events.push({ at: goneAt, text: `pod object deleted${lost ? `, ${lost} request${lost === 1 ? '' : 's'} failed` : ', no requests failed'}`, tone: lost ? 'bad' : 'good' })

  events.sort((a, b) => a.at - b.at)

  return { hookFor: overrun ? killAt : sleep, termAt, killAt, closeAt, exitAt, code, killed, goneAt, end: grace + 4, outcomes, events }
}

/** Piecewise time axis: the first seconds get room to show the race, the rest of the grace period is squeezed. */
function axis(end: number) {
  const split = 0.58
  return (t: number) => {
    const c = Math.min(Math.max(t, START), end)
    const f = c <= BREAK ? ((c - START) / (BREAK - START)) * split : split + ((c - BREAK) / (end - BREAK)) * (1 - split)
    return f * 100
  }
}

function Bar({ x, from, to, now, className, label }: { x: (t: number) => number; from: number; to: number; now: number; className: string; label?: string }) {
  if (now <= from) return null
  const left = x(from)
  const width = Math.max(x(Math.min(to, now)) - left, 0.4)
  return (
    <span className={`ro-bar ${className}`} style={{ left: `${left}%`, width: `${width}%` }}>
      {label && <span>{label}</span>}
    </span>
  )
}

function Mark({ x, at, now, className, label }: { x: (t: number) => number; at: number; now: number; className: string; label: string }) {
  if (now < at) return null
  return (
    <motion.span className={`ro-mark ${className}`} style={{ left: `${x(at)}%` }} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }}>
      <span>{label}</span>
    </motion.span>
  )
}

/**
 * A pod's shutdown on one timeline: the delete, the EndpointSlice and kube-proxy catching up, the preStop hook, SIGTERM,
 * the grace period and SIGKILL, with every request the pod served drawn underneath. Lessons use it as <TerminationTimeline />.
 */
export function TerminationTimeline() {
  const [grace, setGrace] = useState<Grace>(30)
  const [hook, setHook] = useState<Hook>('none')
  const [app, setApp] = useState<App>('drains')
  const [now, setNow] = useState(START)
  const [playing, setPlaying] = useState(false)

  const p = plan(grace, hook, app)
  const x = axis(p.end)
  const done = now >= p.end

  useInterval(
    () =>
      setNow((t) => {
        const next = t + (t < BREAK ? 0.1 : 0.45)
        if (next >= p.end) setPlaying(false)
        return Math.min(next, p.end)
      }),
    playing ? 50 : null,
  )

  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setPlaying(false)
    if (now > START) setNow(Infinity)
  }
  const play = () => {
    setNow(START)
    setPlaying(true)
  }

  const shown = [...REQUESTS].filter((r) => r.at <= now)
  const tally = { ok: 0, refused: 0, cut: 0 }
  for (const r of shown) {
    const o = p.outcomes.get(r.id)!
    if (now >= o.end) tally[o.outcome]++
  }
  const events: LogEntry[] = p.events
    .filter((e) => e.at <= now)
    .map((e, i) => ({ id: i, at: `${e.at.toFixed(1)}s`, text: e.text, tone: e.tone }))
    .reverse()
  const ticks = [0, 2, 4, 6, 8, ...(grace > BREAK ? [grace] : []), ...(p.killAt !== grace ? [p.killAt] : [])]

  const status =
    now < 0 ? `${POD}   1/1   Running` : now < p.goneAt ? `${POD}   ${now < p.exitAt ? '1/1' : '0/1'}   Terminating` : `Error from server (NotFound): pods "${POD}" not found`

  return (
    <div className="dg ro">
      <div className="dg-controls">
        <Segment label="terminationGracePeriodSeconds" value={grace} options={[10, 30] as const} onChange={change(setGrace)} />
        <Segment label="preStop" value={hook} options={['none', 'sleep 5', 'sleep 15'] as const} onChange={change(setHook)} />
        <Segment label="app on SIGTERM" value={app} options={['drains', 'dies at once', 'ignores it'] as const} onChange={change(setApp)} />
      </div>

      <div className="ro-timeline">
        <div className="ro-guides" aria-hidden>
          <span className="ro-guide is-zero" style={{ left: `${x(0)}%` }} />
          <span className="ro-guide is-grace" style={{ left: `${x(grace)}%` }} />
          <span className="ro-guide is-break" style={{ left: `${x(BREAK)}%` }} />
          {now > START && now < p.end && <span className="ro-playhead" style={{ left: `${x(now)}%` }} />}
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">Pod</span>
          <div className="ro-track">
            <Bar x={x} from={START} to={0} now={now} className="is-live" label="Running" />
            <Bar x={x} from={0} to={p.goneAt} now={now} className="is-warn" label="Terminating" />
            <Mark x={x} at={p.goneAt} now={now} className="is-end" label="deleted" />
          </div>
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">EndpointSlice</span>
          <div className="ro-track">
            <Bar x={x} from={START} to={0} now={now} className="is-live" label="ready" />
            <Bar x={x} from={0} to={p.goneAt} now={now} className="is-dim" label="terminating" />
          </div>
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">kube-proxy, load balancer</span>
          <div className="ro-track">
            <Bar x={x} from={START} to={0} now={now} className="is-live" label="sending" />
            <Bar x={x} from={0} to={PROPAGATION} now={now} className="is-lag" label="lagging" />
            <Bar x={x} from={PROPAGATION} to={p.end} now={now} className="is-off" label="stopped" />
          </div>
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">kubelet</span>
          <div className="ro-track">
            {p.hookFor > 0 && <Bar x={x} from={0} to={p.hookFor} now={now} className="is-hook" label="preStop" />}
            {p.termAt !== null && <Mark x={x} at={p.termAt} now={now} className="is-term" label="SIGTERM" />}
            {p.killed && <Mark x={x} at={p.killAt} now={now} className="is-kill" label="SIGKILL" />}
          </div>
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">app</span>
          <div className="ro-track">
            <Bar x={x} from={START} to={p.closeAt} now={now} className="is-live" label="accepting" />
            {p.exitAt > p.closeAt && <Bar x={x} from={p.closeAt} to={p.exitAt} now={now} className="is-drain" label="draining" />}
            <Mark x={x} at={p.exitAt} now={now} className={p.code === 0 ? 'is-ok' : 'is-kill'} label={`exit ${p.code}`} />
          </div>
        </div>

        <div className="ro-lane">
          <span className="ro-lane-label">requests to this pod</span>
          <div className="ro-requests" style={{ height: ROW_COUNT * 7 + 2 }}>
            {shown.map((r) => {
              const o = p.outcomes.get(r.id)!
              const end = Math.min(o.end, now)
              const settled = now >= o.end
              return (
                <span
                  key={r.id}
                  className={`ro-req${settled ? ` is-${o.outcome}` : ''}`}
                  style={{ left: `${x(r.at)}%`, width: `${Math.max(x(end) - x(r.at), 0.8)}%`, top: ROWS.get(r.id)! * 7 }}
                />
              )
            })}
          </div>
        </div>

        <div className="ro-axis" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className={t === grace ? 'is-grace' : undefined} style={{ left: `${x(t)}%` }}>
              {t}s
            </span>
          ))}
        </div>
      </div>

      <div className="ro-tally" aria-live="polite">
        <span className="is-ok">{tally.ok} served</span>
        <span className="is-refused">{tally.refused} refused</span>
        <span className="is-cut">{tally.cut} cut off</span>
        {done && (
          <span className="ro-push">
            {p.killed ? 'killed' : 'exited'} with code {p.code} after {p.exitAt.toFixed(1)}s
          </span>
        )}
      </div>

      <div className={`wl-status${done ? (p.code === 0 && !tally.refused && !tally.cut ? ' is-good' : ' is-bad') : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl get pod {POD}</span>
        <span>{status}</span>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={play} disabled={playing}>
          {now > START ? 'Replay' : 'Delete the pod'} <small>kubectl delete pod</small>
        </button>
      </div>

      <EventLog events={events} empty="Delete the pod to watch it shut down." />
    </div>
  )
}
