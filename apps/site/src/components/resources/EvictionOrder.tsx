import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { EventLog, type LogEntry } from '../workloads/ui'

interface Pod {
  name: string
  qos: 'BestEffort' | 'Burstable' | 'Guaranteed'
  request: number
  limit: number | null
  usage: number
  high: boolean
  evicted: boolean
}

const NODE_MEM = 3584
const SYSTEM = 500
const THRESHOLD = 100
const SLIDER_MAX = 1536

const START: Pod[] = [
  { name: 'batch', qos: 'BestEffort', request: 0, limit: null, usage: 400, high: false, evicted: false },
  { name: 'web', qos: 'Burstable', request: 512, limit: 1024, usage: 600, high: false, evicted: false },
  { name: 'cache', qos: 'Burstable', request: 1024, limit: 1536, usage: 700, high: false, evicted: false },
  { name: 'db', qos: 'Guaranteed', request: 1024, limit: 1024, usage: 900, high: false, evicted: false },
]

/** The kubelet's order: pods using more than they requested first, then lower priority, then by how far over request. */
function rank(pods: Pod[]) {
  return pods
    .filter((p) => !p.evicted)
    .sort((a, b) => {
      const over = Number(b.usage > b.request) - Number(a.usage > a.request)
      if (over) return over
      if (a.high !== b.high) return a.high ? 1 : -1
      return b.usage - b.request - (a.usage - a.request)
    })
}

const fmt = (mi: number) => (mi >= 1024 ? `${(mi / 1024).toFixed(mi % 1024 ? 2 : 0).replace(/0$/, '')}Gi` : `${Math.round(mi)}Mi`)

/**
 * A node running short of memory. Drag each pod's usage, give one a higher priority, and watch the kubelet's eviction
 * ranking reorder. Push the node past its eviction threshold and the kubelet evicts from the top.
 */
export function EvictionOrder() {
  const [pods, setPods] = useState(START)
  const [events, setEvents] = useState<LogEntry[]>([])
  const [n, setN] = useState(0)

  const live = pods.filter((p) => !p.evicted)
  const used = SYSTEM + live.reduce((s, p) => s + p.usage, 0)
  const available = NODE_MEM - used
  const pressure = available < THRESHOLD
  const order = rank(pods)

  useEffect(() => {
    if (!pressure || !order.length) return
    const id = window.setTimeout(() => {
      const victim = order[0]
      setPods((ps) => ps.map((p) => (p.name === victim.name ? { ...p, evicted: true } : p)))
      setEvents((e) =>
        [
          {
            id: n,
            text: `Evicted ${victim.name}: the node was low on resource: memory. Container was using ${fmt(victim.usage)}, request is ${fmt(victim.request)}`,
            tone: 'bad' as const,
          },
          ...e,
        ].slice(0, 4),
      )
      setN((x) => x + 1)
    }, 1400)
    return () => window.clearTimeout(id)
  }, [pressure, order, n])

  const set = (name: string, patch: Partial<Pod>) => setPods((ps) => ps.map((p) => (p.name === name ? { ...p, ...patch } : p)))

  return (
    <div className="dg res">
      <div className="res-panel res-membar-wrap">
        <div className="res-meter-head">
          <span>node memory</span>
          <span className={pressure ? 'res-bad' : undefined}>
            memory.available {fmt(Math.max(available, 0))} {pressure ? `< ${THRESHOLD}Mi` : ''}
          </span>
        </div>
        <div className="res-membar">
          <span className="is-system" style={{ width: `${(SYSTEM / NODE_MEM) * 100}%` }}>
            system
          </span>
          {pods.map((p) => (
            <motion.span key={p.name} className={`is-${p.qos.toLowerCase()}`} animate={{ width: p.evicted ? '0%' : `${(p.usage / NODE_MEM) * 100}%` }} initial={false} transition={{ duration: 0.4 }}>
              {p.name}
            </motion.span>
          ))}
          <i className="res-threshold" style={{ left: `${((NODE_MEM - THRESHOLD) / NODE_MEM) * 100}%` }} />
        </div>
        <AnimatePresence>
          {pressure && (
            <motion.div className="res-pressure" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              Node condition MemoryPressure=True. The kubelet is evicting {order[0]?.name ?? 'nothing'}…
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <ol className="res-rank">
        <AnimatePresence initial={false}>
          {[...order, ...pods.filter((p) => p.evicted)].map((p) => {
            const position = order.indexOf(p)
            return (
              <motion.li key={p.name} layout className={p.evicted ? 'is-evicted' : position === 0 ? 'is-next' : undefined} transition={{ layout: { duration: 0.45, ease: [0.16, 1, 0.3, 1] } }}>
                <span className="res-rank-n">{p.evicted ? '–' : position + 1}</span>
                <span className="res-rank-name">
                  <b>{p.name}</b>
                  <span className={`res-tag is-${p.qos === 'Guaranteed' ? 'good' : p.qos === 'Burstable' ? 'warn' : 'bad'}`}>{p.qos}</span>
                </span>
                <label className="res-rank-usage">
                  <span className="res-muted">
                    uses <b>{fmt(p.usage)}</b> · request {p.request ? fmt(p.request) : 'none'}
                    {p.usage > p.request && !p.evicted ? <em> · over</em> : null}
                  </span>
                  <span className="res-slider">
                  <input
                    type="range"
                    min={0}
                    max={p.limit ?? SLIDER_MAX}
                    step={16}
                    value={p.usage}
                    disabled={p.evicted}
                    aria-label={`${p.name} memory usage`}
                    onChange={(e) => set(p.name, { usage: Number(e.target.value) })}
                  />
                  {p.request > 0 && <i className="res-req-tick" style={{ left: `calc(8px + (100% - 16px) * ${p.request / (p.limit ?? SLIDER_MAX)})` }} aria-hidden />}
                  </span>
                </label>
                <button type="button" className={`res-prio${p.high ? ' is-on' : ''}`} aria-pressed={p.high} disabled={p.evicted} onClick={() => set(p.name, { high: !p.high })}>
                  {p.high ? 'high priority' : 'default priority'}
                </button>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ol>

      <div className="dg-actions">
        <button type="button" className="is-bad" disabled={pressure} onClick={() => set('web', { usage: 1024 })}>
          Surge web to its limit
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setPods(START)
            setEvents([])
          }}
        >
          Reset
        </button>
      </div>
      <EventLog events={events} empty="Drag usage up until memory.available drops under 100Mi." />
    </div>
  )
}
