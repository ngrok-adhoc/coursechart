import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef, useState } from 'react'

type Spot = 'alice' | 'webA' | 'webB' | 'db' | 'secret' | 'cluster' | 'kernel'

interface Probe {
  id: string
  label: string
  from?: Spot
  to?: Spot
  /** Whether the namespace boundary stops it, given the toggles. */
  blocked: (t: Toggles) => boolean
  by: string
  note: (t: Toggles) => string
}
interface Toggles {
  netpol: boolean
  quota: boolean
}

const probes: Probe[] = [
  {
    id: 'names',
    label: 'Both teams name a Deployment web',
    blocked: () => true,
    by: 'Namespaces themselves',
    note: () => 'Names only have to be unique inside a namespace, so team-a/web and team-b/web are different objects. This is the one kind of separation a namespace gives on its own.',
  },
  {
    id: 'secrets',
    label: 'alice reads team-b’s Secret',
    from: 'alice',
    to: 'secret',
    blocked: () => true,
    by: 'RBAC',
    note: () => 'Refused with 403 Forbidden. alice’s RoleBinding sits in team-a, so her permissions stop at its edge. The namespace is only the scope: RBAC does the refusing.',
  },
  {
    id: 'network',
    label: 'web in team-a connects to db in team-b',
    from: 'webA',
    to: 'db',
    blocked: (t) => t.netpol,
    by: 'NetworkPolicy',
    note: (t) =>
      t.netpol
        ? 'Dropped. team-b has a default-deny ingress NetworkPolicy, and the network plugin enforces it. Without a plugin that supports policies, the policy does nothing.'
        : 'It connects. Every pod can reach every other pod by default, whatever their namespaces. Turn on the NetworkPolicy to close it.',
  },
  {
    id: 'dns',
    label: 'web looks up db.team-b.svc.cluster.local',
    from: 'webA',
    to: 'db',
    blocked: () => false,
    by: 'DNS server configuration',
    note: () => 'It resolves. Cluster DNS answers for Services in every namespace. A short name like db only finds team-a’s own db first, which is convenience, not a boundary.',
  },
  {
    id: 'nodes',
    label: 'alice lists the nodes',
    from: 'alice',
    to: 'cluster',
    blocked: () => true,
    by: 'RBAC, with a ClusterRoleBinding',
    note: () => 'Refused. Nodes, PersistentVolumes, ClusterRoles and CRDs belong to no namespace, so no RoleBinding can grant them. Whoever gets them through a ClusterRoleBinding sees them for the whole cluster.',
  },
  {
    id: 'cpu',
    label: 'team-a scales up and eats the nodes',
    blocked: (t) => t.quota,
    by: 'ResourceQuota',
    note: (t) =>
      t.quota
        ? 'Capped. team-a’s ResourceQuota limits how many pods and how much CPU and memory the namespace can request, so team-b keeps room on the shared nodes.'
        : 'Both teams share the same nodes, so one namespace can take the room the other needs. Turn on the ResourceQuota to cap team-a.',
  },
  {
    id: 'escape',
    label: 'A container in team-a breaks out to the node',
    from: 'webA',
    to: 'kernel',
    blocked: () => false,
    by: 'Pod security, seccomp, AppArmor, sandboxes',
    note: () => 'Namespaces don’t reach the node. Pods from both teams run on the same kernel, so a container escape lands next to team-b’s pods. Hardening the pods, or giving teams their own nodes, is what limits this.',
  },
]

/**
 * A cluster shared by two teams, and seven things team-a might do to team-b. Each shows whether the namespace boundary
 * holds and what actually enforces it. Lessons use it as <NamespaceWalls />.
 */
export function NamespaceWalls() {
  const [id, setId] = useState('secrets')
  const [t, setT] = useState<Toggles>({ netpol: false, quota: false })
  const probe = probes.find((p) => p.id === id)!
  const blocked = probe.blocked(t)
  const box = useRef<HTMLDivElement>(null)
  const spots = useRef<Partial<Record<Spot, HTMLElement | null>>>({})
  const wallB = useRef<HTMLDivElement>(null)
  const [path, setPath] = useState<{ x1: number; y1: number; x2: number; y2: number; sx: number; sy: number } | null>(null)

  useLayoutEffect(() => {
    const measure = () => {
      const root = box.current
      const a = probe.from && spots.current[probe.from]
      const b = probe.to && spots.current[probe.to]
      const wall = probe.to === 'cluster' ? b : wallB.current
      if (!root || !a || !b || !wall) return setPath(null)
      const r = root.getBoundingClientRect()
      const ra = a.getBoundingClientRect()
      const rb = b.getBoundingClientRect()
      const x1 = ra.left + ra.width / 2 - r.left
      const y1 = ra.top + ra.height / 2 - r.top
      const x2 = rb.left + rb.width / 2 - r.left
      const y2 = rb.top + rb.height / 2 - r.top
      // Where the line first enters the wall's box: a refused action stops on that edge.
      const w = wall.getBoundingClientRect()
      let enter = 0
      for (const [p0, d, lo, hi] of [
        [x1, x2 - x1, w.left - r.left, w.right - r.left],
        [y1, y2 - y1, w.top - r.top, w.bottom - r.top],
      ]) {
        if (d !== 0) enter = Math.max(enter, Math.min((lo - p0) / d, (hi - p0) / d))
      }
      setPath({ x1, y1, x2, y2, sx: x1 + (x2 - x1) * enter, sy: y1 + (y2 - y1) * enter })
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [probe])

  const ref = (s: Spot) => (el: HTMLElement | null) => {
    spots.current[s] = el
  }
  const hot = (s: Spot) => (probe.from === s || probe.to === s ? ' is-hot' : '')
  const flood = id === 'cpu' ? (t.quota ? 1 : 3) : 0
  const squeezed = id === 'cpu' && !t.quota

  const stopAt = (p: NonNullable<typeof path>) => ({ x: p.sx, y: p.sy })

  return (
    <div className="dg sx nw">
      <div className="nw-probes" role="radiogroup" aria-label="What team-a tries">
        {probes.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === id} className={p.id === id ? 'is-on' : undefined} onClick={() => setId(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="nw-toggles">
        <label className="dg-field dg-check">
          <input type="checkbox" checked={t.netpol} onChange={(e) => setT({ ...t, netpol: e.target.checked })} />
          default-deny NetworkPolicy in team-b
        </label>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={t.quota} onChange={(e) => setT({ ...t, quota: e.target.checked })} />
          ResourceQuota in team-a
        </label>
      </div>

      <div className="nw-cluster" ref={box}>
        <div className={`nw-strip${hot('cluster')}`} ref={ref('cluster')}>
          <span className="sx-kind">cluster-scoped</span>
          <span>Nodes · PersistentVolumes · ClusterRoles · CRDs</span>
        </div>

        <div className="nw-spaces">
          <div className="nw-ns is-a">
            <div className="nw-ns-head">namespace team-a</div>
            <span className={`nw-chip is-person${hot('alice')}`} ref={ref('alice')}>
              alice <small>RoleBinding: admin</small>
            </span>
            <span className={`nw-chip${hot('webA')}${id === 'names' ? ' is-same' : ''}`} ref={ref('webA')}>
              web <small>Deployment</small>
            </span>
          </div>
          <div ref={wallB} className={`nw-ns is-b${blocked && probe.to && probe.to !== 'cluster' && probe.to !== 'kernel' ? ' is-shut' : ''}`}>
            <div className="nw-ns-head">namespace team-b</div>
            <span className={`nw-chip${id === 'names' ? ' is-same' : ''}`} ref={ref('webB')}>
              web <small>Deployment</small>
            </span>
            <span className={`nw-chip${hot('db')}`} ref={ref('db')}>
              db <small>Service</small>
            </span>
            <span className={`nw-chip${hot('secret')}`} ref={ref('secret')}>
              api-key <small>Secret</small>
            </span>
          </div>
        </div>

        <div className={`nw-nodes${hot('kernel')}`} ref={ref('kernel')}>
          {['node-1', 'node-2'].map((n) => (
            <div key={n} className="nw-node">
              <div className="nw-node-head">
                {n} <small>one shared kernel</small>
              </div>
              <div className="nw-pods">
                <span className="nw-pod is-a" />
                <span className={`nw-pod is-b${squeezed ? ' is-squeezed' : ''}`} />
                <AnimatePresence>
                  {Array.from({ length: flood }, (_, i) => (
                    <motion.span key={i} className="nw-pod is-a" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ delay: i * 0.15 }} />
                  ))}
                </AnimatePresence>
                <span className={`nw-pod is-b${squeezed ? ' is-squeezed' : ''}`} />
              </div>
            </div>
          ))}
        </div>

        {path && (
          <svg className="nw-trace" aria-hidden>
            <motion.line
              key={`${id}-${blocked}-line`}
              x1={path.x1}
              y1={path.y1}
              x2={blocked ? stopAt(path).x : path.x2}
              y2={blocked ? stopAt(path).y : path.y2}
              className={blocked ? 'is-deny' : 'is-allow'}
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            />
            <motion.circle
              key={`${id}-${blocked}-dot`}
              r="5"
              className={blocked ? 'is-deny' : 'is-allow'}
              initial={{ cx: path.x1, cy: path.y1 }}
              animate={blocked ? { cx: [path.x1, stopAt(path).x, stopAt(path).x - (path.x2 - path.x1) * 0.06], cy: [path.y1, stopAt(path).y, stopAt(path).y - (path.y2 - path.y1) * 0.06] } : { cx: path.x2, cy: path.y2 }}
              transition={{ duration: 0.8, ease: 'easeOut' }}
            />
            {blocked && (
              <motion.g key={`${id}-x`} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.55 }} style={{ transformOrigin: `${stopAt(path).x}px ${stopAt(path).y}px` }}>
                <circle cx={stopAt(path).x} cy={stopAt(path).y} r="11" className="nw-stop" />
                <path d={`M${stopAt(path).x - 4} ${stopAt(path).y - 4}l8 8m0 -8l-8 8`} className="nw-stop-x" />
              </motion.g>
            )}
          </svg>
        )}
      </div>

      <motion.div key={`${id}-${blocked}`} className={`sx-verdict ${blocked ? 'is-good' : 'is-bad'}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} aria-live="polite">
        <b>{blocked ? 'held' : 'crosses'}</b>
        <span>
          <em>{blocked ? 'Held by' : 'What would hold it'}: {probe.by}.</em> {probe.note(t)}
        </span>
      </motion.div>
    </div>
  )
}
