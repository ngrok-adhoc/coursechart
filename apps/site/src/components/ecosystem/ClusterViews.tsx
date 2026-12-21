import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

interface Pod {
  name: string
  ready: string
  status: 'Running' | 'CrashLoopBackOff' | 'ContainerCreating' | 'Terminating'
  restarts: number
  node: string
  born: number
}

type View = 'kubectl' | 'k9s' | 'gui'
type Ctx = 'dev-admin' | 'prod-viewer'

const START: Pod[] = [
  { name: 'web-7f9c-x2k4q', ready: '1/1', status: 'Running', restarts: 0, node: 'node-a', born: -7200 },
  { name: 'web-7f9c-p8dzm', ready: '1/1', status: 'Running', restarts: 0, node: 'node-b', born: -7100 },
  { name: 'api-5d4b-kq2wn', ready: '1/1', status: 'Running', restarts: 0, node: 'node-a', born: -5400 },
  { name: 'worker-66c8-zt9rv', ready: '1/1', status: 'Running', restarts: 1, node: 'node-c', born: -3600 },
]

function age(born: number, now: number) {
  const s = Math.max(0, now - born)
  if (s >= 3600) return `${Math.floor(s / 3600)}h`
  if (s >= 60) return `${Math.floor(s / 60)}m`
  return `${s}s`
}

/** One scripted change per tick, so the cluster keeps moving while you look at it. */
function step(pods: Pod[], t: number): Pod[] {
  switch (t % 8) {
    case 2:
      return pods.map((p) => (p.name.startsWith('api') ? { ...p, ready: '0/1', status: 'CrashLoopBackOff', restarts: p.restarts + 1 } : p))
    case 4:
      return pods.map((p) => (p.name.startsWith('api') ? { ...p, restarts: p.restarts + 1 } : p))
    case 6:
      return pods.map((p) => (p.name.startsWith('api') ? { ...p, ready: '1/1', status: 'Running' } : p))
    default:
      return pods
  }
}

const NAMES = ['web-7f9c-m3s8d', 'web-7f9c-b6tqh', 'web-7f9c-9wl2c', 'web-7f9c-fz7kp']

/**
 * The same live cluster through kubectl, a k9s-style terminal UI and a Headlamp- or Lens-style window.
 * All three read the kubeconfig and talk to the same API with the same permissions. Lessons use it as <ClusterViews />.
 */
export function ClusterViews() {
  const [view, setView] = useState<View>('k9s')
  const [ctx, setCtx] = useState<Ctx>('dev-admin')
  const [pods, setPods] = useState(START)
  const [tick, setTick] = useState(0)
  const [snap, setSnap] = useState<{ pods: Pod[]; at: number } | null>(null)
  const [sel, setSel] = useState('api-5d4b-kq2wn')
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null)

  useEffect(() => {
    const t = window.setInterval(() => setTick((n) => n + 1), 1500)
    return () => window.clearInterval(t)
  }, [])
  useEffect(() => {
    if (tick === 0) return
    // ContainerCreating settles, Terminating disappears, then the scripted change runs.
    setPods((ps) =>
      step(
        ps.filter((p) => p.status !== 'Terminating').map((p) => (p.status === 'ContainerCreating' ? { ...p, status: 'Running', ready: '1/1' } : p)),
        tick,
      ),
    )
  }, [tick])

  const now = tick * 15
  const selected = pods.find((p) => p.name === sel) ?? pods[0]

  const del = () => {
    if (!selected) return
    if (ctx === 'prod-viewer') {
      setMsg({ text: `Error from server (Forbidden): pods "${selected.name}" is forbidden: User "prod-viewer" cannot delete resource "pods"`, bad: true })
      return
    }
    // The ReplicaSet notices the missing pod and creates a replacement.
    const prefix = selected.name.split('-').slice(0, 2).join('-')
    const fresh = NAMES.find((n) => !pods.some((p) => p.name === n)) ?? `${prefix}-n${tick}`
    const replacement = `${prefix}-${fresh.split('-')[2]}`
    setPods((ps) => [
      ...ps.map((p) => (p.name === selected.name ? { ...p, status: 'Terminating' as const } : p)),
      { name: replacement, ready: '0/1', status: 'ContainerCreating', restarts: 0, node: 'node-b', born: now },
    ])
    setSel(replacement)
    setMsg({ text: `pod "${selected.name}" deleted. Its ReplicaSet starts ${replacement}.`, bad: false })
  }

  const cls = (p: Pod) => `is-${p.status === 'Running' ? 'ok' : p.status === 'CrashLoopBackOff' ? 'bad' : 'wait'}`

  return (
    <div className="dg eco eco-views">
      <div className="eco-bar">
        <div className="dg-tabs" role="group" aria-label="Tool">
          {(
            [
              ['kubectl', 'kubectl'],
              ['k9s', 'k9s'],
              ['gui', 'Headlamp / Lens'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" className={view === id ? 'is-on' : undefined} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="dg-segment" role="group" aria-label="kubeconfig context">
          {(['dev-admin', 'prod-viewer'] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={ctx === c ? 'is-on' : undefined}
              onClick={() => {
                setCtx(c)
                setMsg(null)
              }}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          {view === 'kubectl' && (
            <div className="eco-term eco-kubectl">
              <div className="eco-term-cmd">
                $ kubectl get pods <span className="eco-term-dim">--context {ctx}</span>
              </div>
              {snap ? (
                <>
                  <pre className="eco-kubectl-table">
                    {['NAME                READY   STATUS             RESTARTS   AGE']
                      .concat(snap.pods.map((p) => `${p.name.padEnd(20)}${p.ready.padEnd(8)}${p.status.padEnd(19)}${String(p.restarts).padEnd(11)}${age(p.born, snap.at)}`))
                      .join('\n')}
                  </pre>
                  <div className="eco-term-warn">
                    A snapshot from {Math.round((now - snap.at) / 15) * 1.5}s ago. {JSON.stringify(snap.pods) !== JSON.stringify(pods) ? 'The cluster has changed since.' : ''}
                  </div>
                </>
              ) : (
                <div className="eco-term-dim">Press run to send the request.</div>
              )}
              <div className="dg-actions">
                <button type="button" onClick={() => setSnap({ pods, at: now })}>
                  Run <small>one request, one answer</small>
                </button>
              </div>
            </div>
          )}

          {view === 'k9s' && (
            <div className="eco-k9s" role="grid" aria-label="k9s pods view">
              <div className="eco-k9s-head">
                <div>
                  <span>Context:</span> {ctx}
                  <br />
                  <span>Cluster:</span> {ctx === 'dev-admin' ? 'dev' : 'prod'}
                  <br />
                  <span>User:</span> {ctx}
                </div>
                <div className="eco-k9s-keys">
                  <span>&lt;l&gt;</span> Logs <span>&lt;d&gt;</span> Describe
                  <br />
                  <span>&lt;ctrl-d&gt;</span> Delete <span>&lt;s&gt;</span> Shell
                </div>
                <div className="eco-k9s-logo">K9s</div>
              </div>
              <div className="eco-k9s-title">
                Pods(<b>default</b>)[{pods.length}]
              </div>
              <div className="eco-k9s-row eco-k9s-cols">
                <span>NAME</span>
                <span className="eco-hide-sm">READY</span>
                <span>STATUS</span>
                <span>RS</span>
                <span className="eco-hide-sm">NODE</span>
                <span>AGE</span>
              </div>
              {pods.map((p) => (
                <button key={p.name} type="button" className={`eco-k9s-row ${cls(p)}${p.name === selected?.name ? ' is-sel' : ''}`} onClick={() => setSel(p.name)}>
                  <span>{p.name}</span>
                  <span className="eco-hide-sm">{p.ready}</span>
                  <span>{p.status}</span>
                  <span>{p.restarts}</span>
                  <span className="eco-hide-sm">{p.node}</span>
                  <span>{age(p.born, now)}</span>
                </button>
              ))}
              <div className="eco-k9s-crumb">
                <span>&lt;pod&gt;</span>
              </div>
            </div>
          )}

          {view === 'gui' && (
            <div className="eco-gui">
              <div className="eco-gui-side" aria-hidden>
                <b>{ctx === 'dev-admin' ? 'dev' : 'prod'}</b>
                <span>Cluster</span>
                <span className="is-on">Pods</span>
                <span>Deployments</span>
                <span>Services</span>
                <span>Events</span>
              </div>
              <div className="eco-gui-main">
                <div className="eco-gui-list">
                  {pods.map((p) => (
                    <motion.button
                      key={p.name}
                      layout
                      type="button"
                      className={`eco-gui-pod ${cls(p)}${p.name === selected?.name ? ' is-sel' : ''}`}
                      onClick={() => setSel(p.name)}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: p.status === 'Terminating' ? 0.4 : 1 }}
                    >
                      <i aria-hidden />
                      <span className="eco-gui-name">{p.name}</span>
                      <span className="eco-gui-status">{p.status}</span>
                      <span className="eco-gui-meta">
                        {p.restarts} restarts · {age(p.born, now)}
                      </span>
                    </motion.button>
                  ))}
                </div>
                {selected && (
                  <div className={`eco-gui-detail ${cls(selected)}`}>
                    <strong>{selected.name}</strong>
                    <span>
                      {selected.node} · {selected.ready} ready
                    </span>
                    <div className="eco-gui-chart" aria-hidden>
                      {Array.from({ length: 14 }, (_, n) => (
                        <i key={n} style={{ height: `${20 + ((n * 37 + selected.name.length * 11 + tick * 7) % 70)}%` }} />
                      ))}
                    </div>
                    <small>CPU, last 10 minutes</small>
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {view !== 'kubectl' && (
        <div className="dg-actions">
          <button type="button" className="is-bad" onClick={del} disabled={!selected || selected.status === 'Terminating'}>
            Delete pod <small>{selected?.name}</small>
          </button>
        </div>
      )}
      <AnimatePresence>
        {msg && view !== 'kubectl' && (
          <motion.div key={msg.text} className={`eco-views-msg${msg.bad ? ' is-bad' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            {msg.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
