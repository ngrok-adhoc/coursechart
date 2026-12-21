import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

interface PodReq {
  id: number
  name: string
  cpu: number
  mem: number
  /** Share of its request the pod is actually using right now. */
  use: number
  hue: string
}

interface NodeDef {
  name: string
  cpuCap: number
  memCap: number
}

/** Each node keeps back 300m CPU and 1Gi of memory for the system and the kubelet, plus 100Mi for the eviction threshold. */
const RESERVED_CPU = 300
const RESERVED_MEM = 1024
const EVICTION_MEM = 100

const NODES: NodeDef[] = [
  { name: 'node-1', cpuCap: 4000, memCap: 8192 },
  { name: 'node-2', cpuCap: 4000, memCap: 8192 },
  { name: 'node-3', cpuCap: 2000, memCap: 4096 },
]

const allocCpu = (n: NodeDef) => n.cpuCap - RESERVED_CPU
const allocMem = (n: NodeDef) => n.memCap - RESERVED_MEM - EVICTION_MEM

const SIZES = {
  small: { cpu: 250, mem: 256 },
  medium: { cpu: 1000, mem: 1024 },
  large: { cpu: 2000, mem: 3072 },
  none: { cpu: 0, mem: 0 },
} as const
type Size = keyof typeof SIZES

const HUES = ['#8fb8ff', '#c39bff', '#6fd3b8', '#f2b86b', '#ff9bb0', '#9fd6ff']

const START: Record<string, PodReq[]> = {
  'node-1': [{ id: 1, name: 'api', cpu: 1500, mem: 2048, use: 0.3, hue: HUES[0] }],
  'node-2': [
    { id: 2, name: 'db', cpu: 2000, mem: 4096, use: 0.45, hue: HUES[1] },
    { id: 3, name: 'cache', cpu: 500, mem: 1024, use: 0.2, hue: HUES[2] },
  ],
  'node-3': [{ id: 4, name: 'worker', cpu: 1000, mem: 1024, use: 0.25, hue: HUES[3] }],
}

const fmtCpu = (m: number) => `${m}m`
const fmtMem = (mi: number) => (mi >= 1024 ? `${(mi / 1024).toFixed(mi % 1024 ? 1 : 0)}Gi` : `${mi}Mi`)

type Verdict = { ok: true; score: number } | { ok: false; reason: string }

function judge(node: NodeDef, pods: PodReq[], cpu: number, mem: number): Verdict {
  const usedCpu = pods.reduce((s, p) => s + p.cpu, 0)
  const usedMem = pods.reduce((s, p) => s + p.mem, 0)
  const noCpu = usedCpu + cpu > allocCpu(node)
  const noMem = usedMem + mem > allocMem(node)
  if (noCpu && noMem) return { ok: false, reason: 'Insufficient cpu, Insufficient memory' }
  if (noCpu) return { ok: false, reason: 'Insufficient cpu' }
  if (noMem) return { ok: false, reason: 'Insufficient memory' }
  // The default NodeResourcesFit scoring, LeastAllocated: the more room left after placing the pod, the better.
  const freeCpu = (allocCpu(node) - usedCpu - cpu) / allocCpu(node)
  const freeMem = (allocMem(node) - usedMem - mem) / allocMem(node)
  return { ok: true, score: Math.round(((freeCpu + freeMem) / 2) * 100) }
}

/**
 * Three nodes, each with capacity, the slice kept back for the system, and allocatable filled by pod requests.
 * Schedule pods of different sizes and watch the scheduler compare requests, never live usage, against what's left.
 */
export function NodeFit() {
  const [size, setSize] = useState<Size>('medium')
  const [pods, setPods] = useState(START)
  const [verdicts, setVerdicts] = useState<Record<string, Verdict> | null>(null)
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'bad' } | null>(null)
  const [nextId, setNextId] = useState(10)

  const schedule = () => {
    const { cpu, mem } = SIZES[size]
    const v: Record<string, Verdict> = {}
    for (const n of NODES) v[n.name] = judge(n, pods[n.name], cpu, mem)
    setVerdicts(v)
    const fits = NODES.filter((n) => v[n.name].ok)
    const name = `web-${nextId}`
    if (!fits.length) {
      const counts = new Map<string, number>()
      for (const x of Object.values(v)) if (!x.ok) for (const r of x.reason.split(', ')) counts.set(r, (counts.get(r) ?? 0) + 1)
      const reasons = [...counts].map(([r, n]) => `${n} ${r}`).join(', ')
      setMessage({ text: `${name} Pending. 0/${NODES.length} nodes are available: ${reasons}.`, tone: 'bad' })
      return
    }
    const best = fits.reduce((a, b) => ((v[b.name] as { score: number }).score > (v[a.name] as { score: number }).score ? b : a))
    const pod: PodReq = { id: nextId, name, cpu, mem, use: 0.15 + Math.random() * 0.35, hue: HUES[nextId % HUES.length] }
    setPods((p) => ({ ...p, [best.name]: [...p[best.name], pod] }))
    setNextId(nextId + 1)
    setMessage({ text: `Successfully assigned default/${name} to ${best.name}`, tone: 'good' })
  }

  const removeNewest = () => {
    let newest: { node: string; id: number } | null = null
    for (const n of NODES) for (const p of pods[n.name]) if (p.id >= 10 && (!newest || p.id > newest.id)) newest = { node: n.name, id: p.id }
    if (!newest) return
    const { node, id } = newest
    setPods((p) => ({ ...p, [node]: p[node].filter((x) => x.id !== id) }))
    setVerdicts(null)
    setMessage(null)
  }

  const added = NODES.some((n) => pods[n.name].some((p) => p.id >= 10))

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Segment
          label="next pod requests"
          value={size}
          options={Object.keys(SIZES) as Size[]}
          onChange={(s) => {
            setSize(s)
            setVerdicts(null)
          }}
          format={(s) => (s === 'none' ? 'nothing' : `${fmtCpu(SIZES[s].cpu)} · ${fmtMem(SIZES[s].mem)}`)}
        />
      </div>

      <div className="res-nodes">
        {NODES.map((n) => {
          const v = verdicts?.[n.name]
          const best = verdicts && v?.ok && Object.values(verdicts).every((o) => !o.ok || o.score <= v.score)
          return (
            <section key={n.name} className={`res-node${v ? (v.ok ? (best ? ' is-win' : ' is-fit') : ' is-out') : ''}`}>
              <header>
                <span className="res-mono">{n.name}</span>
                <span className="res-muted">
                  {n.cpuCap / 1000} CPU · {fmtMem(n.memCap)}
                </span>
              </header>
              <Meter label="cpu" cap={n.cpuCap} reserved={RESERVED_CPU} pods={pods[n.name]} pick={(p) => p.cpu} fmt={fmtCpu} />
              <Meter label="memory" cap={n.memCap} reserved={RESERVED_MEM + EVICTION_MEM} pods={pods[n.name]} pick={(p) => p.mem} fmt={fmtMem} />
              <ul className="res-podlist">
                <AnimatePresence initial={false}>
                  {pods[n.name].map((p) => (
                    <motion.li key={p.id} layout initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} style={{ '--hue': p.hue } as React.CSSProperties}>
                      <span>{p.name}</span>
                      <span className="res-muted">{p.cpu ? `${fmtCpu(p.cpu)} · ${fmtMem(p.mem)}` : 'BestEffort, no requests'}</span>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              <footer className="res-verdict" aria-live="polite">
                {v ? v.ok ? <span className={best ? 'is-good' : undefined}>{best ? `picked · score ${v.score}` : `fits · score ${v.score}`}</span> : <span className="is-bad">{v.reason}</span> : <span className="res-muted">&nbsp;</span>}
              </footer>
            </section>
          )
        })}
      </div>

      <div className="res-legend">
        <span className="is-reserved">reserved for system and eviction</span>
        <span className="is-requested">requested by pods</span>
        <span className="is-used">actually in use</span>
      </div>

      <AnimatePresence mode="wait">
        {message && (
          <motion.div key={message.text} className={`res-status${message.tone === 'bad' ? ' is-bad' : ''}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <span className="res-prompt">{message.tone === 'bad' ? 'Warning  FailedScheduling  default-scheduler' : 'Normal  Scheduled  default-scheduler'}</span>
            <span className="res-state">{message.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="dg-actions">
        <button type="button" onClick={schedule}>
          Schedule a pod
        </button>
        <button type="button" disabled={!added} onClick={removeNewest}>
          Delete the newest
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setPods(START)
            setVerdicts(null)
            setMessage(null)
          }}
        >
          Reset
        </button>
      </div>
    </div>
  )
}

function Meter({ label, cap, reserved, pods, pick, fmt }: { label: string; cap: number; reserved: number; pods: PodReq[]; pick: (p: PodReq) => number; fmt: (n: number) => string }) {
  const alloc = cap - reserved
  const requested = pods.reduce((s, p) => s + pick(p), 0)
  const used = pods.reduce((s, p) => s + pick(p) * p.use, 0)
  const pct = (n: number) => `${(n / cap) * 100}%`
  return (
    <div className="res-meter">
      <div className="res-meter-head">
        <span>{label}</span>
        <span>
          {fmt(requested)} of {fmt(alloc)} requested
        </span>
      </div>
      <div className="res-meter-track">
        <div className="res-meter-alloc" style={{ width: pct(alloc) }}>
          <AnimatePresence initial={false}>
            {pods.map((p) =>
              pick(p) ? (
                <motion.span
                  key={p.id}
                  className="res-meter-block"
                  style={{ '--hue': p.hue } as React.CSSProperties}
                  initial={{ width: 0 }}
                  animate={{ width: `${(pick(p) / alloc) * 100}%` }}
                  exit={{ width: 0 }}
                  transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                />
              ) : null,
            )}
          </AnimatePresence>
        </div>
        <div className="res-meter-reserved" style={{ width: pct(reserved) }} />
      </div>
      <div className="res-meter-use">
        <motion.span animate={{ width: pct(used) }} initial={false} transition={{ duration: 0.5 }} />
      </div>
    </div>
  )
}
