import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, suffix, useInterval } from '../workloads/ui'
import { areaPath, linePath, useWidth, yOf } from './chart'

const MODES = ['Off', 'Initial', 'Recreate', 'InPlaceOrRecreate'] as const
type Mode = (typeof MODES)[number]

const H = 110
const MAX = 1280
const SLOTS = 96
const OLD = 1024
const LOWER = 380
const TARGET = 512
const UPPER = 860

/** Eight days of memory use, sampled every two hours: quiet nights, busier days. */
const HISTORY = Array.from({ length: SLOTS }, (_, i) => {
  const day = Math.sin(((i % 12) / 12) * Math.PI * 2 - Math.PI / 2)
  return 330 + 90 * Math.max(0, day) + 18 * Math.sin(i * 2.3) + (i % 37 === 20 ? 70 : 0)
})

interface Pod {
  name: string
  request: number
  restarts: number
  state: 'running' | 'evicting' | 'resizing'
}

function startPods(): Pod[] {
  return [0, 1, 2].map(() => ({ name: `api-${suffix()}`, request: OLD, restarts: 0, state: 'running' as const }))
}

const fmt = (mi: number) => (mi >= 1024 ? `${(mi / 1024).toFixed(1).replace(/\.0$/, '')}Gi` : `${Math.round(mi)}Mi`)

/**
 * A Deployment whose pods ask for 1Gi but use far less. The VPA recommender's numbers sit over the usage history, and
 * the update mode decides what happens to running pods when the updater acts on them.
 */
export function VpaModes() {
  const [mode, setMode] = useState<Mode>('Recreate')
  const [chartRef, W] = useWidth<HTMLElement>()
  const [pods, setPods] = useState(startPods)
  const [running, setRunning] = useState(false)
  const [events, setEvents] = useState<LogEntry[]>([])
  const log = (text: string, tone?: LogEntry['tone']) => setEvents((e) => [{ id: Math.random(), text, tone }, ...e].slice(0, 4))

  // The updater works through one pod at a time, so the Deployment never loses more than one replica.
  useInterval(
    () => {
      const busy = pods.find((p) => p.state !== 'running')
      if (busy) {
        if (busy.state === 'evicting') {
          const fresh = { name: `api-${suffix()}`, request: TARGET, restarts: 0, state: 'running' as const }
          setPods((ps) => ps.map((p) => (p.name === busy.name ? fresh : p)))
          log(`ReplicaSet created ${fresh.name}; VPA admission set its memory request to ${fmt(TARGET)}`, 'good')
        } else {
          setPods((ps) => ps.map((p) => (p.name === busy.name ? { ...p, state: 'running', request: TARGET } : p)))
          log(`Resized ${busy.name} in place to ${fmt(TARGET)}, no restart`, 'good')
        }
        return
      }
      const next = pods.find((p) => p.request !== TARGET)
      if (!next) {
        setRunning(false)
        return
      }
      if (mode === 'Recreate') {
        setPods((ps) => ps.map((p) => (p.name === next.name ? { ...p, state: 'evicting' } : p)))
        log(`Updater evicted ${next.name}: requests ${fmt(next.request)}, recommendation ${fmt(TARGET)}`, 'warn')
      } else {
        setPods((ps) => ps.map((p) => (p.name === next.name ? { ...p, state: 'resizing' } : p)))
        log(`Updater patched ${next.name} through the resize subresource`)
      }
    },
    running ? 1100 : null,
  )

  const act = () => {
    if (mode === 'Off') log('Off: the recommendation is only written to the VPA status. Nothing changes.')
    else if (mode === 'Initial') log("Initial: running pods are left alone. Only pods created from now on get the recommendation.")
    else setRunning(true)
  }

  const addPod = () => {
    const request = mode === 'Off' ? OLD : TARGET
    const pod = { name: `api-${suffix()}`, request, restarts: 0, state: 'running' as const }
    setPods((ps) => [...ps, pod])
    log(mode === 'Off' ? `Created ${pod.name} with the template's ${fmt(OLD)}` : `Created ${pod.name}; VPA admission set its memory request to ${fmt(TARGET)}`, mode === 'Off' ? undefined : 'good')
  }

  const reset = (m: Mode = mode) => {
    setMode(m)
    setPods(startPods())
    setRunning(false)
    setEvents([])
  }

  const wasted = pods.reduce((s, p) => s + p.request, 0) - pods.length * 420

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Segment label="updateMode" value={mode} options={MODES} onChange={(m) => reset(m)} />
      </div>

      <section className="res-chart" ref={chartRef}>
        <header>
          <span className="res-kind">memory, last 8 days</span>
          <span className="res-mono">
            target {fmt(TARGET)} · lowerBound {fmt(LOWER)} · upperBound {fmt(UPPER)}
          </span>
        </header>
        <svg className="dg-svg" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label="Memory use against the 1Gi request and the VPA recommendation">
          <rect className="res-band" x={0} width={W} y={yOf(UPPER, MAX, H)} height={yOf(LOWER, MAX, H) - yOf(UPPER, MAX, H)} />
          <path d={areaPath(HISTORY, MAX, H, SLOTS, W)} fill="rgba(195,155,255,0.16)" />
          <path d={linePath(HISTORY, MAX, H, SLOTS, W)} className="res-line is-mem" />
          <g className="res-guide is-request">
            <line x1={0} x2={W} y1={yOf(OLD, MAX, H)} y2={yOf(OLD, MAX, H)} />
            <text x={6} y={yOf(OLD, MAX, H) - 5}>
              requested today {fmt(OLD)}
            </text>
          </g>
          <g className="res-guide is-target">
            <line x1={0} x2={W} y1={yOf(TARGET, MAX, H)} y2={yOf(TARGET, MAX, H)} />
            <text x={W - 6} y={yOf(TARGET, MAX, H) - 5} textAnchor="end">
              recommended {fmt(TARGET)}
            </text>
          </g>
        </svg>
      </section>

      <div className="res-vpa-pods">
        <AnimatePresence mode="popLayout" initial={false}>
          {pods.map((p) => (
            <motion.div
              key={p.name}
              layout
              className={`res-vpa-pod is-${p.state}`}
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: p.state === 'evicting' ? 0.5 : 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7, filter: 'grayscale(1)' }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            >
              <span className="res-mono">{p.name}</span>
              <span className="res-vpa-bar" title="request, with a tick at typical use">
                <motion.span animate={{ width: `${(p.request / OLD) * 100}%` }} initial={false} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
                <i style={{ left: `${(400 / OLD) * 100}%` }} />
              </span>
              <span className="res-muted res-vpa-meta">
                <span>{p.state === 'evicting' ? 'Evicted' : p.state === 'resizing' ? 'resizing…' : `requests ${fmt(p.request)}`}</span>
                <span>restarts {p.restarts}</span>
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <p className="dg-note">{wasted > 0 ? `${fmt(wasted)} requested beyond what these pods typically use: room the scheduler can't give to anything else.` : 'Requests now match use, and the scheduler can pack that memory with other pods.'}</p>

      <div className="dg-actions">
        <button type="button" disabled={running || pods.every((p) => p.request === TARGET)} onClick={act}>
          Let the updater run
        </button>
        <button type="button" disabled={running} onClick={addPod}>
          Create a new pod
        </button>
        <button type="button" className="is-quiet" onClick={() => reset()}>
          Reset
        </button>
      </div>
      <EventLog events={events} empty="Pick a mode, then let the updater run." />
    </div>
  )
}
