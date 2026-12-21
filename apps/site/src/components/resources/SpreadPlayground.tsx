import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment, suffix } from '../workloads/ui'

const ZONES = ['eu-west-1a', 'eu-west-1b', 'eu-west-1c'] as const
const NODES = ZONES.flatMap((zone, z) => [0, 1].map((i) => ({ name: `node-${z * 2 + i + 1}`, zone })))
const SLOTS = 3

type Key = 'zone' | 'hostname'
type When = 'DoNotSchedule' | 'ScheduleAnyway'

interface Pod {
  id: string
  node: string
}

type Verdict = { ok: true; skew: number } | { ok: false; reason: string }

const short = (zone: string) => zone.slice(-2)

interface Opts {
  key: Key
  maxSkew: number
  when: When
  full: boolean
}

const zoneOf = (node: string): string => NODES.find((n) => n.name === node)!.zone
const capacityOf = (node: string, full: boolean) => (full && zoneOf(node) === ZONES[2] ? 0 : SLOTS)

function countsFor(pods: Pod[], key: Key) {
  const domains: string[] = key === 'zone' ? [...ZONES] : NODES.map((n) => n.name)
  const counts = Object.fromEntries(domains.map((d) => [d, pods.filter((p) => (key === 'zone' ? zoneOf(p.node) : p.node) === d).length]))
  return { counts, min: Math.min(...domains.map((d) => counts[d])) }
}

function judge(pods: Pod[], o: Opts): Record<string, Verdict> {
  const { counts, min } = countsFor(pods, o.key)
  const out: Record<string, Verdict> = {}
  for (const n of NODES) {
    if (pods.filter((p) => p.node === n.name).length >= capacityOf(n.name, o.full)) {
      out[n.name] = { ok: false, reason: 'Insufficient cpu' }
      continue
    }
    // Skew if the pod lands here: this domain's count plus one, minus the smallest count in any domain.
    const skew = counts[o.key === 'zone' ? n.zone : n.name] + 1 - min
    out[n.name] = o.when === 'DoNotSchedule' && skew > o.maxSkew ? { ok: false, reason: `skew ${skew} > maxSkew ${o.maxSkew}` } : { ok: true, skew }
  }
  return out
}

/** Picks a node for one pod, or explains why none fits, in the words of a FailedScheduling event. */
function place(pods: Pod[], o: Opts): { node: string; verdicts: Record<string, Verdict> } | { why: string; verdicts: Record<string, Verdict> } {
  const v = judge(pods, o)
  const fits = NODES.filter((n) => v[n.name].ok)
  if (!fits.length) {
    const spread = NODES.filter((n) => !v[n.name].ok && (v[n.name] as { reason: string }).reason.startsWith('skew')).length
    const cpu = NODES.length - spread
    const parts = [cpu && `${cpu} Insufficient cpu`, spread && `${spread} node(s) didn't match pod topology spread constraints`].filter(Boolean)
    return { why: `0/${NODES.length} nodes are available: ${parts.join(', ')}.`, verdicts: v }
  }
  // Lowest skew wins; ties go to the node with fewer pods, as other scoring would usually decide.
  const load = (n: string) => pods.filter((p) => p.node === n).length
  const best = fits.reduce((a, b) => {
    const sa = (v[a.name] as { skew: number }).skew
    const sb = (v[b.name] as { skew: number }).skew
    if (sa !== sb) return sb < sa ? b : a
    return load(b.name) < load(a.name) ? b : a
  })
  return { node: best.name, verdicts: v }
}

/**
 * Six nodes in three zones and a Deployment with a topology spread constraint. Add replicas one at a time and watch the
 * scheduler count matching pods per domain, or fill up a zone and see what DoNotSchedule does when a domain can't grow.
 */
export function SpreadPlayground() {
  const [key, setKey] = useState<Key>('zone')
  const [maxSkew, setMaxSkew] = useState<1 | 2>(1)
  const [when, setWhen] = useState<When>('DoNotSchedule')
  const [full, setFull] = useState(false)
  const [pods, setPods] = useState<Pod[]>([])
  const [pending, setPending] = useState<{ id: string; why: string }[]>([])
  const [verdicts, setVerdicts] = useState<Record<string, Verdict> | null>(null)

  const opts: Opts = { key, maxSkew, when, full }
  const { counts, min } = countsFor(pods, key)
  const capacity = (node: string) => capacityOf(node, full)

  /** Schedules the queued pods in order against the given settings; whatever doesn't fit stays Pending. */
  const run = (startPods: Pod[], queue: { id: string; why: string }[], o: Opts) => {
    let placed = startPods
    const still: { id: string; why: string }[] = []
    let last: Record<string, Verdict> | null = null
    for (const q of queue) {
      const r = place(placed, o)
      last = r.verdicts
      if ('node' in r) placed = [...placed, { id: q.id, node: r.node }]
      else still.push({ id: q.id, why: r.why })
    }
    setPods(placed)
    setPending(still)
    setVerdicts(last)
  }

  const add = () => run(pods, [...pending, { id: suffix(), why: '' }], opts)

  const removeFrom = (zone: string) => {
    const victim = [...pods].reverse().find((p) => zoneOf(p.node) === zone)
    if (!victim) return
    const rest = pods.filter((x) => x.id !== victim.id)
    if (pending.length) run(rest, pending, opts)
    else {
      setPods(rest)
      setVerdicts(null)
    }
  }

  const reset = () => {
    setPods([])
    setPending([])
    setVerdicts(null)
  }

  /** Applies a settings change; pods already placed stay put, and Pending ones get another try. */
  const update = (patch: Partial<Opts>) => {
    const o = { ...opts, ...patch }
    setKey(o.key)
    setMaxSkew(o.maxSkew as 1 | 2)
    setWhen(o.when)
    setFull(o.full)
    if (pending.length) run(pods, pending, o)
    else setVerdicts(null)
  }

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Segment label="topologyKey" value={key} options={['zone', 'hostname'] as const} onChange={(v) => update({ key: v })} format={(k) => (k === 'zone' ? 'topology.kubernetes.io/zone' : 'kubernetes.io/hostname')} />
      </div>
      <div className="dg-controls">
        <Segment label="maxSkew" value={maxSkew} options={[1, 2] as const} onChange={(v) => update({ maxSkew: v })} />
        <Segment label="whenUnsatisfiable" value={when} options={['DoNotSchedule', 'ScheduleAnyway'] as const} onChange={(v) => update({ when: v })} />
      </div>

      <div className="res-zones">
        {ZONES.map((zone, zi) => (
          <section key={zone} className={`res-zone${full && zi === 2 ? ' is-full' : ''}`}>
            <header>
              <span className="res-kind">zone</span>
              <span className="res-mono">{zone}</span>
              {key === 'zone' && (
                <span className={`res-tag${counts[zone] === min ? ' is-accent' : ''}`}>
                  {counts[zone]} pod{counts[zone] === 1 ? '' : 's'}
                  {counts[zone] === min ? ' · min' : ''}
                </span>
              )}
            </header>
            <div className="res-zone-nodes">
              {NODES.filter((n) => n.zone === zone).map((n) => {
                const v = verdicts?.[n.name]
                const here = pods.filter((p) => p.node === n.name)
                return (
                  <div key={n.name} className={`res-znode${v ? (v.ok ? ' is-fit' : ' is-out') : ''}`}>
                    <div className="res-znode-head">
                      <span className="res-mono">{n.name}</span>
                      {key === 'hostname' && <span className={`res-tag${counts[n.name] === min ? ' is-accent' : ''}`}>{counts[n.name]}</span>}
                    </div>
                    <div className="res-znode-slots">
                      {Array.from({ length: SLOTS }, (_, i) => (
                        <span key={i} className={`res-zslot${i >= capacity(n.name) ? ' is-taken' : ''}`}>
                          <AnimatePresence>
                            {here[i] && <motion.span key={here[i].id} className="res-zpod" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 24 }} />}
                          </AnimatePresence>
                        </span>
                      ))}
                    </div>
                    <div className="res-znode-verdict">{v ? v.ok ? <span className="is-good">skew {v.skew}</span> : <span className="is-bad">{v.reason}</span> : ' '}</div>
                  </div>
                )
              })}
            </div>
            <button type="button" className="res-zone-remove" disabled={!pods.some((p) => zoneOf(p.node) === zone)} onClick={() => removeFrom(zone)}>
              − remove a pod here
            </button>
          </section>
        ))}
      </div>

      <AnimatePresence>
        {pending.length > 0 && (
          <motion.div className="res-status is-bad" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <span className="res-prompt">
              {pending.length} pod{pending.length === 1 ? '' : 's'} Pending · Warning FailedScheduling
            </span>
            <span className="res-state">{pending.at(-1)!.why}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="dg-actions">
        <button type="button" onClick={add}>
          Add a replica
        </button>
        <button type="button" className={full ? 'is-bad' : undefined} aria-pressed={full} onClick={() => update({ full: !full })}>
          {full ? 'Free up eu-west-1c' : 'Fill up eu-west-1c'}
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>
      <p className="dg-note">
        {key === 'zone' ? `Zones: ${ZONES.map((z) => `${short(z)} ${counts[z]}`).join(' · ')}. ` : ''}
        Global minimum {min}, so a domain may hold at most {min + maxSkew} matching {min + maxSkew === 1 ? 'pod' : 'pods'}{when === 'ScheduleAnyway' ? ' before the scheduler only prefers elsewhere' : ''}.
      </p>
    </div>
  )
}
