import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, Stepper, useInterval } from '../workloads/ui'

type Policy = 'OrderedReady' | 'Parallel'
type Retention = 'Retain' | 'Delete'
type PodState = 'Pending' | 'ContainerCreating' | 'Running' | 'Terminating'

interface SPod {
  ord: number
  state: PodState
  node: string
  /** Bumped every time a pod with this name is created, so the card animates in again. */
  gen: number
}

interface Sim {
  replicas: number
  pods: SPod[]
  /** Ordinals that have a PVC, and whether the current pod reattached an existing one. */
  pvcs: Record<number, 'new' | 'reused' | 'idle'>
  gen: number
  events: LogEntry[]
  nextEvent: number
}

const MAX = 5
const NODES = ['node-1', 'node-2', 'node-3']
const name = (ord: number) => `db-${ord}`
const claim = (ord: number) => `data-db-${ord}`

function initial(): Sim {
  const pods = [0, 1, 2].map((ord) => ({ ord, state: 'Running' as const, node: NODES[ord], gen: ord }))
  return { replicas: 3, pods, pvcs: { 0: 'new', 1: 'new', 2: 'new' }, gen: 3, events: [], nextEvent: 0 }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

function tick(sim: Sim, policy: Policy, retention: Retention): Sim {
  let next: Sim = sim
  // The kubelets move pods along; terminated pods disappear, and scaled-away claims go if the policy says so.
  const pods: SPod[] = []
  for (const p of sim.pods) {
    if (p.state === 'Terminating') {
      if (p.ord >= sim.replicas && retention === 'Delete' && next.pvcs[p.ord]) {
        const pvcs = { ...next.pvcs }
        delete pvcs[p.ord]
        next = log({ ...next, pvcs }, `whenScaled: Delete removed ${claim(p.ord)} and its volume`, 'bad')
      } else if (p.ord >= sim.replicas) {
        next = { ...next, pvcs: { ...next.pvcs, [p.ord]: 'idle' } }
      }
      continue
    }
    pods.push(p.state === 'Pending' ? { ...p, state: 'ContainerCreating' } : p.state === 'ContainerCreating' ? { ...p, state: 'Running' } : p)
  }
  next = { ...next, pods }

  const has = (ord: number) => pods.some((p) => p.ord === ord)
  const missing = Array.from({ length: sim.replicas }, (_, i) => i).filter((i) => !has(i))
  const condemned = pods.filter((p) => p.ord >= sim.replicas).sort((a, b) => b.ord - a.ord)
  const terminating = sim.pods.some((p) => p.state === 'Terminating')
  const ready = (below: number) => pods.filter((p) => p.ord < below).every((p) => p.state === 'Running') && !terminating

  const create = (ord: number) => {
    const reused = next.pvcs[ord] !== undefined
    const pod: SPod = { ord, state: 'Pending', node: NODES[Math.floor(Math.random() * NODES.length)], gen: next.gen }
    next = { ...next, gen: next.gen + 1, pods: [...next.pods, pod].sort((a, b) => a.ord - b.ord), pvcs: { ...next.pvcs, [ord]: reused ? 'reused' : 'new' } }
    next = log(next, reused ? `create Pod ${name(ord)} on ${pod.node}, reusing claim ${claim(ord)}` : `create Claim ${claim(ord)}, create Pod ${name(ord)} on ${pod.node}`, 'good')
  }
  const stop = (p: SPod) => {
    next = log({ ...next, pods: next.pods.map((q) => (q.ord === p.ord ? { ...q, state: 'Terminating' } : q)) }, `delete Pod ${name(p.ord)}`, 'warn')
  }

  if (policy === 'Parallel') {
    missing.forEach(create)
    condemned.forEach(stop)
    return next
  }
  if (missing.length && ready(missing[0])) create(missing[0])
  else if (!missing.length && condemned.length && ready(condemned[0].ord)) stop(condemned[0])
  return next
}

/**
 * A StatefulSet you can scale and poke: ordered creation and removal, one claim per ordinal that outlives its pod, and
 * pods that come back with the same name and the same claim. Lessons use it as <StatefulSetScale />.
 */
export function StatefulSetScale() {
  const [policy, setPolicy] = useState<Policy>('OrderedReady')
  const [retention, setRetention] = useState<Retention>('Retain')
  const [sim, setSim] = useState(initial)

  useInterval(() => setSim((s) => tick(s, policy, retention)), 850)

  const scale = (n: number) => setSim((s) => log({ ...s, replicas: n }, `kubectl scale statefulset db --replicas=${n}`))
  const kill = (ord: number) =>
    setSim((s) => {
      const p = s.pods.find((q) => q.ord === ord)
      if (!p || p.state === 'Terminating') return s
      return log({ ...s, pods: s.pods.map((q) => (q.ord === ord ? { ...q, state: 'Terminating' } : q)) }, `kubectl delete pod ${name(ord)}`, 'bad')
    })

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Stepper label="replicas" value={sim.replicas} min={0} max={MAX} onChange={scale} />
        <Segment label="podManagementPolicy" value={policy} options={['OrderedReady', 'Parallel'] as const} onChange={setPolicy} />
        <Segment label="whenScaled" value={retention} options={['Retain', 'Delete'] as const} onChange={setRetention} />
      </div>

      <div className="sto-sts">
        {Array.from({ length: MAX }, (_, ord) => {
          const pod = sim.pods.find((p) => p.ord === ord)
          const pvc = sim.pvcs[ord]
          const wanted = ord < sim.replicas
          return (
            <div key={ord} className={`sto-ord${wanted ? ' is-wanted' : ''}`}>
              <span className="sto-ord-n">{ord}</span>
              <div className="sto-ord-pod">
                <AnimatePresence mode="popLayout">
                  {pod ? (
                    <motion.button
                      type="button"
                      key={pod.gen}
                      className={`sto-spod is-${pod.state.toLowerCase()}`}
                      title={`Delete ${name(ord)}`}
                      onClick={() => kill(ord)}
                      initial={{ opacity: 0, scale: 0.7 }}
                      animate={{ opacity: pod.state === 'Terminating' ? 0.45 : 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.7, filter: 'grayscale(1)' }}
                      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <span className="sto-mono sto-spod-name">{name(ord)}</span>
                      <span className="sto-small">{pod.state}</span>
                      <span className="sto-small sto-muted">{pod.node}</span>
                      <span className="sto-mono sto-small sto-dns">{name(ord)}.db</span>
                    </motion.button>
                  ) : (
                    <span className="sto-ord-empty">{wanted ? 'waiting' : ''}</span>
                  )}
                </AnimatePresence>
              </div>
              <div className="sto-ord-link" data-on={pod && pvc ? '' : undefined} />
              <AnimatePresence mode="popLayout">
                {pvc ? (
                  <motion.div
                    key="pvc"
                    className={`sto-spvc is-${pvc}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.7, filter: 'blur(3px)' }}
                  >
                    <span className="sto-mono">{claim(ord)}</span>
                    <span className="sto-small">{pvc === 'idle' ? 'Bound, no pod' : pvc === 'reused' ? 'reattached' : 'Bound'}</span>
                  </motion.div>
                ) : (
                  <span key="none" className="sto-ord-empty is-pvc">no claim</span>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </div>

      <p className="sto-hint sto-muted">Click a pod to delete it.</p>
      <EventLog events={sim.events} empty="Scale up and down, or delete a pod." />
    </div>
  )
}
