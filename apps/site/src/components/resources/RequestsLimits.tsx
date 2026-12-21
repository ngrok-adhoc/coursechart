import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'
import { areaPath, bandPath, linePath, push, useWidth, yOf } from './chart'

const SLOTS = 90
const TICK_MS = 200
const H = 110
const CPU_MAX = 2
/** CPU the node has spare for this container once its neighbours have had theirs. */
const NODE_SPARE_CPU = 1.6
const MEM_MAX = 1024
/** With no memory limit, the leak runs until the node itself runs low and the kubelet steps in. */
const NODE_LOW_MEM = 900

const CPU_REQUESTS = ['100m', '250m', '500m'] as const
const CPU_LIMITS = ['none', '500m', '1'] as const
const MEM_REQUESTS = ['128Mi', '256Mi'] as const
const MEM_LIMITS = ['none', '256Mi', '512Mi'] as const

const cores = (q: string) => (q === 'none' ? null : q.endsWith('m') ? Number(q.slice(0, -1)) / 1000 : Number(q))
const mib = (q: string) => (q === 'none' ? null : Number(q.replace('Mi', '')))
const milli = (c: number) => `${Math.round(c * 1000)}m`

type State = 'running' | 'backoff' | 'evicted'

interface Sim {
  t: number
  demand: number[]
  used: number[]
  mem: number[]
  memNow: number
  spike: number
  state: State
  restarts: number
  backoffLeft: number
  backoffStep: number
  lastReason: string | null
  events: LogEntry[]
  nextEvent: number
}

const BASE_CPU = Array.from({ length: SLOTS }, (_, i) => 0.3 + 0.08 * Math.sin((i - SLOTS) / 5) + 0.03 * Math.sin(i * 1.7))
const BASE_MEM = Array.from({ length: SLOTS }, (_, i) => 186 + 4 * Math.sin(i * 0.9))

/** Starts with a full chart of quiet history, so the first thing you see is a steady baseline. */
const START: Sim = {
  t: 0,
  demand: BASE_CPU,
  used: BASE_CPU,
  mem: BASE_MEM,
  memNow: 180,
  spike: 0,
  state: 'running',
  restarts: 0,
  backoffLeft: 0,
  backoffStep: 0,
  lastReason: null,
  events: [],
  nextEvent: 0,
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, at: `${sim.t}s`, text, tone }, ...sim.events].slice(0, 5), nextEvent: sim.nextEvent + 1 }
}

function tick(sim: Sim, cpuLimit: number | null, memRequest: number, memLimit: number | null, leak: boolean): Sim {
  let s: Sim = { ...sim, t: sim.t + 1, spike: Math.max(0, sim.spike - 1) }
  if (s.state === 'evicted') return { ...s, demand: push(s.demand, 0, SLOTS), used: push(s.used, 0, SLOTS), mem: push(s.mem, 0, SLOTS) }

  if (s.state === 'backoff') {
    // Long back-offs would leave the chart flat for minutes, so waiting runs five times faster.
    s = { ...s, t: s.t + 4, backoffLeft: s.backoffLeft - 5 }
    if (s.backoffLeft <= 0) s = log({ ...s, state: 'running', memNow: 150 }, `Started container app (restart ${s.restarts})`)
    else return { ...s, demand: push(s.demand, 0, SLOTS), used: push(s.used, 0, SLOTS), mem: push(s.mem, 0, SLOTS) }
  }

  const demand = Math.max(0.05, 0.3 + 0.08 * Math.sin(s.t / 5) + Math.random() * 0.06 + (s.spike > 0 ? 1.4 : 0))
  const used = Math.min(demand, cpuLimit ?? NODE_SPARE_CPU)
  const memNow = leak ? s.memNow + 13 + Math.random() * 4 : s.memNow + (190 - s.memNow) * 0.15 + (Math.random() - 0.5) * 8
  s = { ...s, demand: push(s.demand, demand, SLOTS), used: push(s.used, used, SLOTS), mem: push(s.mem, memNow, SLOTS), memNow }

  if (memLimit !== null && memNow > memLimit) {
    const wait = Math.min(10 * 2 ** s.backoffStep, 300)
    s = log(s, `OOMKilled: app used more than its ${memLimit}Mi limit. Exit code 137`, 'bad')
    s = log(
      { ...s, state: 'backoff', restarts: s.restarts + 1, backoffLeft: wait, backoffStep: s.backoffStep + 1, memNow: 0, lastReason: 'OOMKilled' },
      `Back-off ${wait}s restarting failed container app`,
      'warn',
    )
  } else if (memLimit === null && memNow > NODE_LOW_MEM) {
    s = log(
      { ...s, state: 'evicted', memNow: 0 },
      `Evicted: the node was low on resource: memory. Container app was using ${Math.round(memNow)}Mi, request is ${memRequest}Mi`,
      'bad',
    )
  }
  return s
}

/**
 * One container under load, drawn live: CPU it wants against CPU it gets, and memory against its request and limit.
 * Spike the traffic to see throttling, leak memory to see an OOM kill, or drop the limit to see the node evict the pod.
 */
export function RequestsLimits() {
  const [cpuReq, setCpuReq] = useState<(typeof CPU_REQUESTS)[number]>('250m')
  const [cpuLim, setCpuLim] = useState<(typeof CPU_LIMITS)[number]>('500m')
  const [memReq, setMemReq] = useState<(typeof MEM_REQUESTS)[number]>('256Mi')
  const [memLim, setMemLim] = useState<(typeof MEM_LIMITS)[number]>('512Mi')
  const [leak, setLeak] = useState(false)
  const [sim, setSim] = useState(START)
  const [chartRef, W] = useWidth<HTMLElement>()

  const cpuRequest = cores(cpuReq)!
  const cpuLimit = cores(cpuLim)
  const memRequest = mib(memReq)!
  const memLimit = mib(memLim)

  useInterval(() => setSim((s) => tick(s, cpuLimit, memRequest, memLimit, leak)), TICK_MS)

  const recent = sim.demand.slice(-15)
  const wanted = recent.reduce((a, b) => a + b, 0)
  const got = sim.used.slice(-15).reduce((a, b) => a + b, 0)
  const throttled = cpuLimit !== null && wanted > 0 ? Math.round(((wanted - got) / wanted) * 100) : 0
  const nowDemand = sim.demand.at(-1) ?? 0
  const nowUsed = sim.used.at(-1) ?? 0
  const capped = sim.state === 'running' && nowDemand - nowUsed > 0.05
  const overRequest = sim.state === 'running' && sim.memNow > memRequest

  const status = sim.state === 'evicted' ? 'Evicted' : sim.state === 'backoff' ? (sim.restarts > 1 ? 'CrashLoopBackOff' : 'OOMKilled') : 'Running'

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Segment label="cpu request" value={cpuReq} options={CPU_REQUESTS} onChange={setCpuReq} disabled={(v) => cpuLimit !== null && cores(v)! > cpuLimit} />
        <Segment label="cpu limit" value={cpuLim} options={CPU_LIMITS} onChange={setCpuLim} disabled={(v) => v !== 'none' && cores(v)! < cpuRequest} />
      </div>
      <div className="dg-controls">
        <Segment label="memory request" value={memReq} options={MEM_REQUESTS} onChange={setMemReq} disabled={(v) => memLimit !== null && mib(v)! > memLimit} />
        <Segment label="memory limit" value={memLim} options={MEM_LIMITS} onChange={setMemLim} disabled={(v) => v !== 'none' && mib(v)! < memRequest} />
      </div>

      <section className="res-chart" ref={chartRef}>
        <header>
          <span className="res-kind">cpu</span>
          <span className="res-mono">
            wants {milli(nowDemand)} · gets {milli(nowUsed)}
          </span>
          <AnimatePresence>
            {capped && (
              <motion.span key="t" className="res-tag is-bad" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                {cpuLimit !== null ? `throttled ${throttled}%` : 'node is full'}
              </motion.span>
            )}
          </AnimatePresence>
        </header>
        <svg className="dg-svg" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label={`CPU: wants ${milli(nowDemand)}, gets ${milli(nowUsed)}`}>
          <defs>
            <linearGradient id="res-cpu-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--cc-accent)" stopOpacity="0.55" />
              <stop offset="1" stopColor="var(--cc-accent)" stopOpacity="0.04" />
            </linearGradient>
            <pattern id="res-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="rgba(255,107,125,0.12)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#ff6b7d" strokeWidth="2" strokeOpacity="0.55" />
            </pattern>
          </defs>
          {[0.5, 1, 1.5].map((v) => (
            <line key={v} className="res-grid" x1="0" x2={W} y1={yOf(v, CPU_MAX, H)} y2={yOf(v, CPU_MAX, H)} />
          ))}
          <path d={areaPath(sim.used, CPU_MAX, H, SLOTS, W)} fill="url(#res-cpu-fill)" />
          <path d={bandPath(sim.demand, sim.used, CPU_MAX, H, SLOTS, W)} fill="url(#res-hatch)" />
          <path d={linePath(sim.used, CPU_MAX, H, SLOTS, W)} className="res-line" />
          <path d={linePath(sim.demand, CPU_MAX, H, SLOTS, W)} className="res-line is-demand" />
          <Guide y={yOf(cpuRequest, CPU_MAX, H)} label={`request ${cpuReq}`} kind="request" width={W} />
          {cpuLimit !== null ? <Guide y={yOf(cpuLimit, CPU_MAX, H)} label={`limit ${cpuLim}`} kind="limit" width={W} /> : <Guide y={yOf(NODE_SPARE_CPU, CPU_MAX, H)} label="no limit: whatever the node has spare" kind="node" width={W} />}
        </svg>
      </section>

      <section className="res-chart">
        <header>
          <span className="res-kind">memory</span>
          <span className="res-mono">{Math.round(sim.memNow)}Mi in use</span>
          <AnimatePresence>
            {overRequest && (
              <motion.span key="o" className="res-tag is-warn" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                above request: first to go if the node runs short
              </motion.span>
            )}
          </AnimatePresence>
        </header>
        <svg className="dg-svg" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label={`Memory: ${Math.round(sim.memNow)}Mi in use`}>
          <defs>
            <linearGradient id="res-mem-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#c39bff" stopOpacity="0.55" />
              <stop offset="1" stopColor="#c39bff" stopOpacity="0.04" />
            </linearGradient>
          </defs>
          {[256, 512, 768].map((v) => (
            <line key={v} className="res-grid" x1="0" x2={W} y1={yOf(v, MEM_MAX, H)} y2={yOf(v, MEM_MAX, H)} />
          ))}
          <path d={areaPath(sim.mem, MEM_MAX, H, SLOTS, W)} fill="url(#res-mem-fill)" />
          <path d={linePath(sim.mem, MEM_MAX, H, SLOTS, W)} className="res-line is-mem" />
          <Guide y={yOf(memRequest, MEM_MAX, H)} label={`request ${memReq}`} kind="request" width={W} />
          {memLimit !== null ? <Guide y={yOf(memLimit, MEM_MAX, H)} label={`limit ${memLim}`} kind="limit" width={W} /> : <Guide y={yOf(NODE_LOW_MEM, MEM_MAX, H)} label="no limit: node runs low here" kind="node" width={W} />}
        </svg>
      </section>

      <div className={`res-status${sim.state === 'running' ? '' : ' is-bad'}`} aria-live="polite">
        <span className="res-prompt">$ kubectl get pod app</span>
        <span className="res-table">
          <span>NAME</span>
          <span>READY</span>
          <span>STATUS</span>
          <span>RESTARTS</span>
          <span>app</span>
          <span>{sim.state === 'running' ? '1/1' : '0/1'}</span>
          <span className="res-state">{status}</span>
          <span>{sim.restarts}</span>
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={sim.state !== 'running' || sim.spike > 0} onClick={() => setSim((s) => log({ ...s, spike: 30 }, 'Traffic spike: app wants about 1.7 CPUs'))}>
          Traffic spike
        </button>
        <button type="button" className={leak ? 'is-bad' : undefined} aria-pressed={leak} onClick={() => setLeak(!leak)}>
          {leak ? 'Fix the leak' : 'Leak memory'}
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setSim(START)
            if (sim.state !== 'evicted') setLeak(false)
          }}
        >
          {sim.state === 'evicted' ? 'Replace the pod' : 'Reset'}
        </button>
      </div>

      <EventLog events={sim.events} empty="Spike the traffic or leak some memory." />
    </div>
  )
}

function Guide({ y, label, kind, width }: { y: number; label: string; kind: 'request' | 'limit' | 'node'; width: number }) {
  return (
    <g className={`res-guide is-${kind}`}>
      <motion.line x1="0" x2={width} animate={{ y1: y, y2: y }} initial={false} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }} />
      <motion.text x={kind === 'request' ? 6 : width - 6} textAnchor={kind === 'request' ? 'start' : 'end'} animate={{ y: y < 14 ? y + 13 : y - 5 }} initial={false} transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
        {label}
      </motion.text>
    </g>
  )
}
