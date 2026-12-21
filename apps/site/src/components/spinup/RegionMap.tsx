import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Mode = 'zonal' | 'regional' | 'stretched' | 'two'
type Region = 'us-east' | 'eu-west'
type ClusterId = 'A' | 'B'

const REGIONS: Region[] = ['us-east', 'eu-west']
const ZONES = ['a', 'b', 'c']

interface Layout {
  label: string
  /** Control plane replicas (etcd members), as zone ids such as "us-east-a". */
  cp: Record<ClusterId, string[]>
  /** Where each cluster's app replicas start. */
  pods: Record<ClusterId, string[]>
  /** A global load balancer sends users to whichever cluster is healthy. */
  global?: boolean
  intro: string
}

const z = (r: Region, zone: string) => `${r}-${zone}`
const every = (r: Region, n: number) => ZONES.flatMap((zone) => Array(n).fill(z(r, zone)) as string[])

const LAYOUTS: Record<Mode, Layout> = {
  zonal: {
    label: 'Zonal',
    cp: { A: [z('us-east', 'a')], B: [] },
    pods: { A: Array(6).fill(z('us-east', 'a')), B: [] },
    intro: 'One control plane and all nodes in a single zone. Cheap and simple, and one zone outage takes everything.',
  },
  regional: {
    label: 'Regional',
    cp: { A: ZONES.map((zone) => z('us-east', zone)), B: [] },
    pods: { A: every('us-east', 2), B: [] },
    intro: 'Control plane replicas and nodes spread over three zones of one region. This is what providers recommend for production.',
  },
  stretched: {
    label: 'Stretched',
    cp: { A: [z('us-east', 'a'), z('us-east', 'b'), z('eu-west', 'a')], B: [] },
    pods: { A: [z('us-east', 'a'), z('us-east', 'a'), z('us-east', 'b'), z('us-east', 'b'), z('eu-west', 'a'), z('eu-west', 'a')], B: [] },
    intro: 'One cluster with etcd members in two regions. Every etcd heartbeat and write now crosses an ocean, and the region holding the majority holds the cluster hostage.',
  },
  two: {
    label: 'Cluster per region',
    cp: { A: ZONES.map((zone) => z('us-east', zone)), B: ZONES.map((zone) => z('eu-west', zone)) },
    pods: { A: every('us-east', 1), B: every('eu-west', 1) },
    global: true,
    intro: 'Two independent regional clusters running the same app, with global load balancing or DNS in front. Neither cluster knows about the other.',
  },
}

interface Pod {
  cluster: ClusterId
  zone: string
  moved?: boolean
}

function clusterHealth(layout: Layout, c: ClusterId, down: Set<string>) {
  const members = layout.cp[c]
  const alive = members.filter((m) => !down.has(m)).length
  return { members: members.length, alive, quorum: members.length > 0 && alive > members.length / 2 }
}

/** Where pods are after the control plane reacts: pods in failed zones move to surviving zones of their cluster, if it still has a quorum. */
function heal(layout: Layout, down: Set<string>): Pod[] {
  const pods: Pod[] = []
  for (const c of ['A', 'B'] as ClusterId[]) {
    const own = layout.pods[c]
    const { quorum } = clusterHealth(layout, c, down)
    const homes = [...new Set(own)].filter((zone) => !down.has(zone))
    let k = 0
    for (const zone of own) {
      if (!down.has(zone)) pods.push({ cluster: c, zone })
      else if (quorum && homes.length) pods.push({ cluster: c, zone: homes[k++ % homes.length], moved: true })
    }
  }
  return pods
}

/**
 * Two regions with three zones each. Pick a topology, then knock out zones or a whole region and see whether the
 * API still answers, how many app replicas still serve, and whether the cluster can heal itself.
 */
export function RegionMap() {
  const [mode, setMode] = useState<Mode>('regional')
  const [down, setDown] = useState<Set<string>>(new Set())
  const [healed, setHealed] = useState(true)
  const layout = LAYOUTS[mode]

  useEffect(() => {
    setHealed(false)
    const id = window.setTimeout(() => setHealed(true), 1400)
    return () => window.clearTimeout(id)
  }, [down, mode])

  const toggleZone = (id: string) =>
    setDown((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggleRegion = (r: Region) =>
    setDown((s) => {
      const ids = ZONES.map((zone) => z(r, zone))
      const all = ids.every((id) => s.has(id))
      const next = new Set(s)
      for (const id of ids) if (all) next.delete(id)
      else next.add(id)
      return next
    })

  const now: Pod[] = (['A', 'B'] as ClusterId[]).flatMap((c) => layout.pods[c].filter((zone) => !down.has(zone)).map((zone) => ({ cluster: c, zone })))
  const pods = healed ? heal(layout, down) : now
  const clusters = (['A', 'B'] as ClusterId[]).filter((c) => layout.cp[c].length)
  const health = clusters.map((c) => ({ c, ...clusterHealth(layout, c, down) }))
  const total = clusters.reduce((n, c) => n + layout.pods[c].length, 0)
  const serving = pods.length
  const used = (r: Region) => clusters.some((c) => [...layout.cp[c], ...layout.pods[c]].some((zone) => zone.startsWith(r)))

  const lost = clusters.reduce((n, c) => n + layout.pods[c].filter((zone) => down.has(zone)).length, 0)
  const verdict = (() => {
    if (!down.size) return { tone: 'good', text: layout.intro }
    if (!pods.length && !now.length) return { tone: 'bad', text: 'Nothing is serving. Users see an outage until the failed zones come back.' }
    if (mode === 'stretched' && health.some((h) => !h.quorum))
      return {
        tone: 'bad',
        text: 'etcd lost its majority, so the API server can’t accept writes. Pods that were already running in eu-west keep running, but nothing can be scheduled, scaled or replaced.',
      }
    if (mode === 'two' && health.some((h) => h.alive === 0))
      return { tone: 'warn', text: 'One cluster is gone, and the global load balancer sends everyone to the other region. It needs enough spare capacity to take the extra load.' }
    if (!lost) return { tone: 'good', text: 'Nothing of this app ran in the failed zone, and etcd kept its majority, so nothing changed.' }
    if (!healed) return { tone: 'warn', text: `${lost} replica${lost > 1 ? 's' : ''} went down with the zone. The node controller marks those nodes unreachable…` }
    if (pods.length < total) return { tone: 'warn', text: 'Replicas in the failed zone are gone and the API can’t replace them.' }
    return {
      tone: 'good',
      text: 'The control plane kept its majority, so the lost pods were evicted and replaced in the surviving zones. In a real cluster that takes about five minutes by default.',
    }
  })()

  return (
    <div className="dg sp sp-region">
      <div className="sp-chips" role="radiogroup" aria-label="Topology">
        {(Object.keys(LAYOUTS) as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={m === mode}
            className={`sp-chip${m === mode ? ' is-on' : ''}`}
            onClick={() => {
              setMode(m)
              setDown(new Set())
            }}
          >
            {LAYOUTS[m].label}
          </button>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {layout.global && (
          <motion.div className="sp-glb" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <span>global load balancer / DNS</span>
            <span className="sp-dim">users → nearest healthy cluster</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="sp-regions">
        {REGIONS.map((r, ri) => (
          <section key={r} className={`sp-region-box${used(r) ? '' : ' is-unused'}`} aria-label={`Region ${r}`}>
            <div className="sp-region-head">
              <span className="sp-node-name">{r}</span>
              {used(r) && (
                <button type="button" className="sp-mini" aria-pressed={ZONES.every((zone) => down.has(z(r, zone)))} onClick={() => toggleRegion(r)}>
                  {ZONES.every((zone) => down.has(z(r, zone))) ? 'restore region' : 'fail region'}
                </button>
              )}
              {!used(r) && <span className="sp-dim">unused</span>}
            </div>
            <div className="sp-zones">
              {ZONES.map((zone) => {
                const id = z(r, zone)
                const isDown = down.has(id)
                const cp = clusters.filter((c) => layout.cp[c].includes(id))
                const here = pods.filter((p) => p.zone === id)
                return (
                  <button
                    key={id}
                    type="button"
                    className={`sp-zone${isDown ? ' is-down' : ''}`}
                    aria-pressed={isDown}
                    aria-label={`Zone ${r}-${zone}${isDown ? ', failed' : ''}`}
                    disabled={!used(r)}
                    onClick={() => toggleZone(id)}
                  >
                    <span className="sp-zone-name">{zone}</span>
                    <span className="sp-zone-cp">
                      {cp.map((c) => (
                        <span key={c} className={`sp-etcd is-${c}`}>
                          etcd
                        </span>
                      ))}
                    </span>
                    <span className="sp-zone-pods">
                      <AnimatePresence>
                        {here.map((p, k) => (
                          <motion.i
                            key={`${p.cluster}-${p.moved ? 'm' : 'o'}-${k}`}
                            className={`sp-dot is-${p.cluster}${p.moved ? ' is-moved' : ''}`}
                            initial={{ opacity: 0, scale: 0.3 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.3 }}
                            transition={{ delay: p.moved ? 0.1 * k : 0 }}
                          />
                        ))}
                      </AnimatePresence>
                    </span>
                    <span className="sp-zone-state">{isDown ? 'down' : ''}</span>
                  </button>
                )
              })}
            </div>
            {ri === 0 && <div className="sp-link-note sp-dim">zones: a few ms apart</div>}
            {ri === 1 && <div className="sp-link-note sp-dim">regions: tens to hundreds of ms apart</div>}
          </section>
        ))}
      </div>

      <div className="sp-region-stats">
        {health.map((h) => (
          <div key={h.c} className={`sp-stat is-${h.quorum ? 'good' : 'bad'}`}>
            <span className="sp-caption">{clusters.length > 1 ? `cluster ${h.c} API` : 'API server'}</span>
            <strong>{h.quorum ? 'up' : 'down'}</strong>
            <span className="sp-dim">
              etcd {h.alive}/{h.members} members
            </span>
          </div>
        ))}
        <div className={`sp-stat is-${serving === total ? 'good' : serving ? 'warn' : 'bad'}`}>
          <span className="sp-caption">replicas serving</span>
          <strong>
            {serving}/{total}
          </strong>
          <span className="sp-dim">{!healed && down.size ? 'rescheduling…' : ' '}</span>
        </div>
      </div>

      <div className={`sp-term is-${verdict.tone}`} aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={verdict.text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {verdict.text}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  )
}
