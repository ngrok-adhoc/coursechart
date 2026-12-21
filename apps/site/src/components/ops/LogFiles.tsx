import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from './ui'

interface LogFile {
  /** The file name under the container's folder. */
  name: string
  /** Which instance of the container wrote it. */
  instance: 'current' | 'previous' | 'rotated'
  lines: string[]
}

interface Container {
  name: string
  restarts: number
  files: LogFile[]
}

interface Pod {
  name: string
  node: string
  uid: string
  containers: Container[]
}

const PODS: Pod[] = [
  {
    name: 'web-7d9f-x2k4q',
    node: 'node-b',
    uid: '4f1c…',
    containers: [
      {
        name: 'app',
        restarts: 1,
        files: [
          { name: '0.log', instance: 'previous', lines: ['starting web 2.4', 'connecting to postgres:5432', 'panic: dial tcp 10.96.0.12:5432: connect: connection refused'] },
          { name: '1.log.20261221-101502', instance: 'rotated', lines: [] },
          { name: '1.log', instance: 'current', lines: ['starting web 2.4', 'connected to postgres, listening on :8080', 'GET /healthz 200 0.4ms', 'GET /api/orders 200 41ms', 'GET /api/orders/88 404 3ms'] },
        ],
      },
      {
        name: 'proxy',
        restarts: 0,
        files: [{ name: '0.log', instance: 'current', lines: ['proxy started, admin on :9901', 'upstream 127.0.0.1:8080 healthy', 'GET /api/orders/88 → 404'] }],
      },
    ],
  },
  {
    name: 'web-7d9f-p8dzm',
    node: 'node-c',
    uid: '9a02…',
    containers: [
      {
        name: 'app',
        restarts: 0,
        files: [{ name: '0.log', instance: 'current', lines: ['starting web 2.4', 'connected to postgres, listening on :8080', 'GET /api/orders 200 38ms'] }],
      },
      {
        name: 'proxy',
        restarts: 0,
        files: [{ name: '0.log', instance: 'current', lines: ['proxy started, admin on :9901', 'upstream 127.0.0.1:8080 healthy'] }],
      },
    ],
  },
]

type Target = 'pod' | 'selector'
type Which = 'default' | 'proxy' | 'all'

/**
 * Build a `kubectl logs` command and see which log files on which nodes it reads, and what it prints.
 * Shows --previous, -c, --all-containers, -l, --tail, --prefix, rotation and deleted pods. Lessons use it as <LogFiles />.
 */
export function LogFiles() {
  const [target, setTarget] = useState<Target>('pod')
  const [which, setWhich] = useState<Which>('default')
  const [previous, setPrevious] = useState(false)
  const [tail, setTail] = useState(false)
  const [prefix, setPrefix] = useState(false)
  const [deleted, setDeleted] = useState(false)

  const pods = target === 'pod' ? [PODS[0]] : PODS
  const containerNames = (p: Pod) => (which === 'all' ? p.containers.map((c) => c.name) : [which === 'proxy' ? 'proxy' : 'app'])

  // Work out which files the command reads, and the error if it can't.
  const reads = new Set<string>()
  let error = ''
  const out: { src: string; line: string }[] = []
  const live = (p: Pod) => !(deleted && p === PODS[0])
  if (target === 'pod' && deleted) error = `Error from server (NotFound): pods "${PODS[0].name}" not found`
  else
    for (const p of pods.filter(live)) {
      for (const cn of containerNames(p)) {
        const c = p.containers.find((x) => x.name === cn)!
        const f = c.files.find((x) => x.instance === (previous ? 'previous' : 'current'))
        if (!f) {
          if (!error) error = `Error from server (BadRequest): previous terminated container "${cn}" in pod "${p.name}" not found`
          continue
        }
        reads.add(`${p.name}/${cn}/${f.name}`)
        const lines = tail ? f.lines.slice(-2) : f.lines
        for (const line of lines) out.push({ src: `[pod/${p.name}/${cn}]`, line })
      }
    }

  const parts = ['kubectl logs']
  parts.push(target === 'pod' ? PODS[0].name : '-l app=web')
  if (which === 'proxy') parts.push('-c proxy')
  if (which === 'all') parts.push('--all-containers')
  if (previous) parts.push('--previous')
  if (tail) parts.push('--tail=2')
  if (prefix) parts.push('--prefix')
  const command = parts.join(' ')
  const defaulted = which === 'default' && !error ? 'Defaulted container "app" out of: app, proxy' : ''

  return (
    <div className="dg ops ops-logs">
      <div className="ops-term ops-prompt-only">
        <span className="ops-dollar">$</span> {command}
      </div>

      <div className="ops-nodes">
        {PODS.map((p) => {
          const gone = !live(p)
          const inScope = pods.includes(p)
          return (
            <div key={p.name} className={`ops-node${inScope ? '' : ' is-out'}`}>
              <div className="ops-node-head">
                <span>{p.node}</span>
                <span>/var/log/pods</span>
              </div>
              <AnimatePresence initial={false}>
                {!gone ? (
                  <motion.div key="dir" className="ops-dir" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0, filter: 'blur(4px)' }} transition={{ duration: 0.45 }}>
                    <div className="ops-dir-name">
                      default_{p.name}_{p.uid}/
                    </div>
                    {p.containers.map((c) => (
                      <div key={c.name} className="ops-ctr">
                        <div className="ops-ctr-name">
                          {c.name}/ <span className="ops-restarts">restarts {c.restarts}</span>
                        </div>
                        <div className="ops-files">
                          {c.files.map((f) => {
                            const on = reads.has(`${p.name}/${c.name}/${f.name}`)
                            return (
                              <motion.div key={f.name} className={`ops-file is-${f.instance}${on ? ' is-read' : ''}`} animate={on ? { scale: [1, 1.04, 1] } : { scale: 1 }} transition={{ duration: 0.4 }}>
                                <span className="ops-file-name">{f.name}</span>
                                <span className="ops-file-tag">{f.instance === 'rotated' ? 'rotated · not read' : f.instance === 'previous' ? 'last instance' : 'running'}</span>
                              </motion.div>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </motion.div>
                ) : (
                  <motion.div key="gone" className="ops-gone" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    Pod deleted. Its log folder went with it.
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      <div className="ops-route" aria-hidden>
        {[...new Set(pods.filter(live).map((p) => p.node))].map((n) => (
          <span key={n} className="ops-hop">
            kubelet · {n}
          </span>
        ))}
        {target === 'pod' && deleted && <span className="ops-hop is-off">kubelet</span>}
        <span className="ops-wire">
          <motion.i key={command + deleted} initial={{ left: '0%', opacity: 0 }} animate={{ left: ['0%', '100%'], opacity: [0, 1, 0] }} transition={{ duration: 0.7, ease: 'easeInOut' }} />
        </span>
        <span className="ops-hop">API server</span>
        <span className="ops-wire">
          <motion.i key={command + deleted} initial={{ left: '0%', opacity: 0 }} animate={{ left: ['0%', '100%'], opacity: [0, 1, 0] }} transition={{ duration: 0.7, delay: 0.35, ease: 'easeInOut' }} />
        </span>
        <span className="ops-hop is-you">kubectl</span>
      </div>

      <div className="ops-term ops-log-out" aria-live="polite">
        <AnimatePresence mode="wait">
          <motion.pre key={command + deleted} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {defaulted && <span className="ops-muted">{defaulted + '\n'}</span>}
            {out.map((o, i) => (
              <motion.span key={i} className="ops-log-line" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 + i * 0.035 }}>
                {prefix && <span className="ops-log-src">{o.src} </span>}
                {o.line}
                {'\n'}
              </motion.span>
            ))}
            {error && <span className="ops-err">{error}</span>}
          </motion.pre>
        </AnimatePresence>
      </div>

      <div className="dg-controls ops-log-controls">
        <Segment label="FROM" value={target} options={['pod', 'selector'] as const} onChange={setTarget} format={(t) => (t === 'pod' ? 'one pod' : '-l app=web')} />
        <Segment label="CONTAINER" value={which} options={['default', 'proxy', 'all'] as const} onChange={setWhich} format={(w) => (w === 'default' ? 'default' : w === 'proxy' ? '-c proxy' : '--all-containers')} />
        <div className="ops-checks">
          <label className="dg-field dg-check">
            <input type="checkbox" checked={previous} onChange={(e) => setPrevious(e.target.checked)} />
            <span>--previous</span>
          </label>
          <label className="dg-field dg-check">
            <input type="checkbox" checked={tail} onChange={(e) => setTail(e.target.checked)} />
            <span>--tail=2</span>
          </label>
          <label className="dg-field dg-check">
            <input type="checkbox" checked={prefix} onChange={(e) => setPrefix(e.target.checked)} />
            <span>--prefix</span>
          </label>
        </div>
        <button type="button" className={`ops-btn${deleted ? ' is-quiet' : ' is-bad'}`} onClick={() => setDeleted((d) => !d)}>
          {deleted ? 'Bring the pod back' : `Delete ${PODS[0].name}`}
        </button>
      </div>
    </div>
  )
}
