import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, suffix, templateHash, useInterval } from './ui'

type PodState = 'starting' | 'ready' | 'crashing' | 'terminating'
type Strategy = 'RollingUpdate' | 'Recreate'
type Budget = '25%' | '0' | '1' | '2'

interface Pod {
  id: string
  rs: string
  state: PodState
}

interface ReplicaSet {
  hash: string
  image: string
  revision: number
  crashes: boolean
}

interface Sim {
  replicas: number
  sets: ReplicaSet[]
  /** The hash of the ReplicaSet that matches the Deployment's current pod template. */
  current: string
  pods: Pod[]
  events: LogEntry[]
  nextEvent: number
  version: number
}

const NAME = 'web'
const TICK_MS = 1100

const live = (p: Pod) => p.state !== 'terminating'
const isReady = (p: Pod) => p.state === 'ready'

/** Turns a maxSurge or maxUnavailable value into pods: percentages round up for surge and down for unavailable. */
function resolve(value: Budget, replicas: number, roundUp: boolean) {
  if (value === '25%') return roundUp ? Math.ceil(replicas / 4) : Math.floor(replicas / 4)
  return Number(value)
}

function rsName(hash: string) {
  return `${NAME}-${hash}`
}

function initial(replicas: number): Sim {
  const image = 'web:1.4'
  const hash = templateHash(image)
  return {
    replicas,
    sets: [{ hash, image, revision: 1, crashes: false }],
    current: hash,
    pods: Array.from({ length: replicas }, () => ({ id: suffix(), rs: hash, state: 'ready' as const })),
    events: [],
    nextEvent: 0,
    version: 4,
  }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 7), nextEvent: sim.nextEvent + 1 }
}

/**
 * One sync of the Deployment controller, after the kubelets have moved pods along. Like the real controller, a sync
 * either scales the new ReplicaSet up or scales old ones down, never both, and it ignores terminating pods.
 */
function tick(sim: Sim, strategy: Strategy, surge: number, unavailable: number): Sim {
  const setOf = (hash: string) => sim.sets.find((s) => s.hash === hash)!
  let pods: Pod[] = sim.pods
    .filter(live)
    .map((p) => (p.state === 'starting' ? { ...p, state: setOf(p.rs).crashes ? 'crashing' : 'ready' } : p))
  let next: Sim = { ...sim, pods }
  const N = sim.replicas
  const mine = pods.filter((p) => p.rs === sim.current)
  const old = pods.filter((p) => p.rs !== sim.current)
  const terminating = sim.pods.some((p) => p.state === 'terminating')

  const scaleNew = (to: number) => {
    const add = Array.from({ length: to - mine.length }, () => ({ id: suffix(), rs: sim.current, state: 'starting' as const }))
    next = log({ ...next, pods: [...pods, ...add] }, `Scaled up replica set ${rsName(sim.current)} to ${to}`)
  }
  const stop = (victims: Pod[]) => {
    const ids = new Set(victims.map((p) => p.id))
    next = { ...next, pods: pods.map((p) => (ids.has(p.id) ? { ...p, state: 'terminating' } : p)) }
    for (const s of sim.sets) {
      const gone = victims.filter((p) => p.rs === s.hash).length
      if (gone) next = log(next, `Scaled down replica set ${rsName(s.hash)} to ${pods.filter((p) => p.rs === s.hash).length - gone}`)
    }
  }

  if (strategy === 'Recreate') {
    if (old.length) stop(old)
    else if (!terminating && mine.length < N) scaleNew(N)
    return next
  }

  if (mine.length < N) {
    const room = Math.min(N + surge - pods.length, N - mine.length)
    if (room > 0) {
      scaleNew(mine.length + room)
      return next
    }
  }
  if (!old.length) return next

  const minAvailable = N - unavailable
  // Old pods that never became ready go first: removing them can't lower availability.
  const newUnavailable = mine.filter((p) => !isReady(p)).length
  const cleanup = old.filter((p) => !isReady(p)).slice(0, Math.max(0, pods.length - minAvailable - newUnavailable))
  const available = pods.filter(isReady).length
  // Oldest ReplicaSets scale down first.
  const byAge = [...old.filter(isReady)].sort((a, b) => setOf(a.rs).revision - setOf(b.rs).revision)
  const victims = [...cleanup, ...byAge.slice(0, Math.max(0, available - minAvailable))]
  if (victims.length) stop(victims)
  return next
}

/**
 * A Deployment you can roll forward, break and roll back, one controller sync at a time, with its ReplicaSets, pods and
 * the maxSurge and maxUnavailable bounds drawn as a gauge. Lessons use it as <RollingUpdate />.
 */
export function RollingUpdate() {
  const [replicas, setReplicas] = useState(4)
  const [strategy, setStrategy] = useState<Strategy>('RollingUpdate')
  const [surgeOpt, setSurge] = useState<Budget>('25%')
  const [unavailOpt, setUnavail] = useState<Budget>('25%')
  const [auto, setAuto] = useState(true)
  const [sim, setSim] = useState(() => initial(4))

  const surge = resolve(surgeOpt, replicas, true)
  const unavailable = resolve(unavailOpt, replicas, false)
  const N = sim.replicas
  const pods = sim.pods.filter(live)
  const mine = pods.filter((p) => p.rs === sim.current)
  const settled = mine.length === N && mine.every(isReady) && pods.length === N && !sim.pods.some((p) => p.state === 'terminating')
  const stalled = !settled && sim.sets.find((s) => s.hash === sim.current)!.crashes
  const step = () => setSim((s) => tick(s, strategy, surge, unavailable))

  useInterval(step, auto && !settled ? TICK_MS : null)

  const restart = (n = replicas, nextStrategy = strategy) => {
    setReplicas(n)
    setStrategy(nextStrategy)
    setSim(initial(n))
  }

  const rollOut = (crashes: boolean) =>
    setSim((s) => {
      const image = crashes ? `web:1.${s.version + 1}-rc` : `web:1.${s.version + 1}`
      const hash = templateHash(image)
      const revision = Math.max(...s.sets.map((r) => r.revision)) + 1
      const next = { ...s, sets: [...s.sets, { hash, image, revision, crashes }], current: hash, version: s.version + 1 }
      return log(next, `Set image to ${image}: new ReplicaSet ${rsName(hash)}, revision ${revision}`)
    })

  const undo = () =>
    setSim((s) => {
      const byRevision = [...s.sets].sort((a, b) => b.revision - a.revision)
      const target = byRevision.find((r) => r.hash !== s.current)
      if (!target) return s
      const revision = byRevision[0].revision + 1
      const sets = s.sets.map((r) => (r.hash === target.hash ? { ...r, revision } : r))
      return log({ ...s, sets, current: target.hash }, `Rolled back to ${target.image}: ${rsName(target.hash)} becomes revision ${revision}`, 'warn')
    })

  const available = pods.filter(isReady).length
  const notReady = pods.length - available
  const slots = Math.max(N + (strategy === 'RollingUpdate' ? surge : 0), pods.length)
  const floor = strategy === 'RollingUpdate' ? N - unavailable : 0
  const lanes = [...sim.sets].sort((a, b) => b.revision - a.revision).slice(0, 3)
  const updatedAvailable = mine.filter(isReady).length
  const status = settled
    ? `deployment "${NAME}" successfully rolled out`
    : mine.length < N
      ? `Waiting for rollout to finish: ${mine.length} out of ${N} new replicas have been updated...`
      : pods.length > N
        ? `Waiting for rollout to finish: ${pods.length - N} old replicas are pending termination...`
        : `Waiting for rollout to finish: ${updatedAvailable} of ${N} updated replicas are available...`

  return (
    <div className="dg wl">
      <div className="dg-controls">
        <Segment label="replicas" value={replicas} options={[3, 4, 6, 10] as const} onChange={(n) => restart(n)} />
        <Segment label="strategy" value={strategy} options={['RollingUpdate', 'Recreate'] as const} onChange={(s) => restart(replicas, s)} />
      </div>
      {strategy === 'RollingUpdate' && (
        <div className="dg-controls">
          <Segment
            label="maxSurge"
            value={surgeOpt}
            options={['25%', '0', '1', '2'] as const}
            onChange={setSurge}
            disabled={(v) => resolve(v, replicas, true) === 0 && unavailable === 0}
          />
          <Segment
            label="maxUnavailable"
            value={unavailOpt}
            options={['25%', '0', '1', '2'] as const}
            onChange={setUnavail}
            disabled={(v) => resolve(v, replicas, false) === 0 && surge === 0}
          />
          <span className="wl-muted wl-resolved">
            = up to {N + surge} pods, at least {N - unavailable} available
          </span>
        </div>
      )}

      <div className="wl-gauge" aria-label={`${available} available, ${notReady} not ready, ${pods.length} total`}>
        <div className="wl-gauge-track" style={{ gridTemplateColumns: `repeat(${slots}, 1fr)` }}>
          {Array.from({ length: slots }, (_, i) => (
            <span key={i} className={`wl-cell${i < available ? ' is-ready' : i < pods.length ? ' is-pending' : ''}${i >= N ? ' is-surge' : ''}`} />
          ))}
          {floor > 0 && floor < N && <span className={`wl-marker is-min${floor / slots < 0.2 ? ' is-low' : ''}`} style={{ left: `${(floor / slots) * 100}%` }} data-label={`min available ${floor}`} />}
          <span className="wl-marker is-end" style={{ left: `${(N / slots) * 100}%` }} data-label={floor === N ? `min = replicas ${N}` : `replicas ${N}`} />
        </div>
        <div className="wl-gauge-legend">
          <span className="is-ready">{available} available</span>
          <span className="is-pending">{notReady} not ready</span>
          <span>{pods.length} total</span>
        </div>
      </div>

      <div className="wl-deploy">
        <div className="wl-deploy-head">
          <span className="wl-kind">Deployment</span>
          <span>{NAME}</span>
          <span className="wl-muted">replicas {N}</span>
        </div>
        <motion.div layout className="wl-lanes">
          <AnimatePresence initial={false}>
            {lanes.map((rs) => {
              const own = sim.pods.filter((p) => p.rs === rs.hash)
              const ready = own.filter(isReady).length
              const isNew = rs.hash === sim.current
              return (
                <motion.section
                  layout
                  key={rs.hash}
                  className={`wl-lane${isNew ? ' is-new' : ''}${own.filter(live).length === 0 ? ' is-empty' : ''}`}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                >
                  <header>
                    <span className="wl-kind">ReplicaSet</span>
                    <span className="wl-mono">{rsName(rs.hash)}</span>
                    <span className="wl-tag">rev {rs.revision}</span>
                    {isNew && <span className="wl-tag is-accent">current template</span>}
                    <span className="wl-mono wl-muted wl-push">
                      {rs.image} · {ready}/{own.filter(live).length} ready
                    </span>
                  </header>
                  <div className="wl-pods">
                    <AnimatePresence mode="popLayout">
                      {own.map((p) => (
                        <motion.div
                          layout
                          key={p.id}
                          className={`wl-pod is-${p.state}`}
                          initial={{ opacity: 0, scale: 0.6 }}
                          animate={{ opacity: p.state === 'terminating' ? 0.45 : 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.6, filter: 'grayscale(1)' }}
                          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                        >
                          <span className="wl-pod-name">…{p.id}</span>
                          <span className="wl-pod-state">{p.state === 'starting' ? 'ContainerCreating' : p.state === 'crashing' ? 'CrashLoopBackOff' : p.state === 'ready' ? 'Running' : 'Terminating'}</span>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                    {own.length === 0 && <span className="wl-muted wl-zero">0 pods, kept for rollback</span>}
                  </div>
                </motion.section>
              )
            })}
          </AnimatePresence>
        </motion.div>
      </div>

      <div className={`wl-status${settled ? ' is-good' : stalled ? ' is-bad' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl rollout status deployment/{NAME}</span>
        <span>{stalled ? `${status} New pods are crashing, so the rollout is stuck.` : status}</span>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => rollOut(false)}>
          Roll out <small>web:1.{sim.version + 1}</small>
        </button>
        <button type="button" className="is-bad" onClick={() => rollOut(true)}>
          Roll out a crashing build
        </button>
        <button type="button" disabled={sim.sets.length < 2} onClick={undo}>
          Undo <small>rollout undo</small>
        </button>
        <span className="wl-push wl-playback">
          <button type="button" className="is-quiet" aria-pressed={auto} onClick={() => setAuto(!auto)}>
            {auto ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="is-quiet" disabled={auto || settled} onClick={step}>
            Step
          </button>
        </span>
      </div>

      <EventLog events={sim.events} empty="Roll out a new version to see the controller scale its ReplicaSets." />
    </div>
  )
}
