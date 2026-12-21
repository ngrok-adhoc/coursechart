import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Stepper, templateHash, useInterval } from '../workloads/ui'

type PodState = 'Pending' | 'Running' | 'Terminating' | 'CrashLoopBackOff'

interface Rev {
  n: number
  image: string
  broken: boolean
}

interface UPod {
  ord: number
  rev: number
  state: PodState
  gen: number
}

interface Sim {
  revs: Rev[]
  /** The revision the template currently asks for. */
  update: number
  pods: UPod[]
  gen: number
  events: LogEntry[]
  nextEvent: number
}

const REPLICAS = 4

function initial(): Sim {
  return {
    revs: [{ n: 1, image: 'db:1.0', broken: false }],
    update: 1,
    pods: Array.from({ length: REPLICAS }, (_, ord) => ({ ord, rev: 1, state: 'Running' as const, gen: ord })),
    gen: REPLICAS,
    events: [],
    nextEvent: 0,
  }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

/**
 * One pass of the kubelets and the StatefulSet controller's RollingUpdate. A replaced pod gets the update revision if its
 * ordinal is at or above the partition, and keeps its old revision below it. The controller only replaces the next pod,
 * highest ordinal first, when every pod is Running and Ready.
 */
function tick(sim: Sim, partition: number): Sim {
  let next = sim
  let gen = sim.gen
  const rev = (n: number) => sim.revs.find((r) => r.n === n)!
  const pods = sim.pods.map((p): UPod => {
    if (p.state === 'Terminating') {
      const r = p.ord >= partition ? sim.update : p.rev
      next = log(next, `create Pod db-${p.ord} at ${rev(r).image}`, r === sim.update ? 'good' : undefined)
      return { ord: p.ord, rev: r, state: 'Pending', gen: gen++ }
    }
    if (p.state === 'Pending') return { ...p, state: rev(p.rev).broken ? 'CrashLoopBackOff' : 'Running' }
    return p
  })
  next = { ...next, pods, gen }
  if (pods.some((p) => p.state !== 'Running')) return next

  const target = [...pods].reverse().find((p) => p.ord >= partition && p.rev !== sim.update)
  if (target) {
    next = log({ ...next, pods: pods.map((p) => (p === target ? { ...p, state: 'Terminating' as const } : p)) }, `delete Pod db-${target.ord} to update it`, 'warn')
  }
  return next
}

/**
 * A StatefulSet rolling update with a partition: highest ordinal first, one pod at a time, and the manual fix a broken
 * rollout needs. Lessons use it as <StatefulSetUpdate />.
 */
export function StatefulSetUpdate() {
  const [partition, setPartition] = useState(0)
  const [sim, setSim] = useState(initial)

  useInterval(() => setSim((s) => tick(s, partition)), 1000)

  const current = sim.revs.find((r) => r.n === sim.update)!
  const rollOut = (broken: boolean) =>
    setSim((s) => {
      const n = s.revs.length + 1
      const version = s.revs.filter((r) => !r.broken).length
      const image = broken ? `db:1.${version}-bad` : `db:1.${version}`
      return log({ ...s, revs: [...s.revs, { n, image, broken }], update: n }, `Template changed to ${image}: revision ${n}`)
    })
  const revert = () =>
    setSim((s) => {
      const good = [...s.revs].reverse().find((r) => !r.broken && r.n !== s.update)
      if (!good) return s
      const stuck = s.pods.some((p) => p.state === 'CrashLoopBackOff')
      return log({ ...s, update: good.n }, `Template reverted to ${good.image}${stuck ? '. The crashing pod still blocks the rollout' : ''}`, 'warn')
    })
  const kill = (ord: number) => setSim((s) => log({ ...s, pods: s.pods.map((p) => (p.ord === ord && p.state !== 'Terminating' ? { ...p, state: 'Terminating' } : p)) }, `kubectl delete pod db-${ord}`, 'bad'))

  const updated = sim.pods.filter((p) => p.rev === sim.update && p.state === 'Running').length
  const crashing = sim.pods.find((p) => p.state === 'CrashLoopBackOff')
  const due = sim.pods.filter((p) => p.ord >= partition).length
  const status = crashing
    ? `Waiting for 1 pods to be ready... db-${crashing.ord} is in CrashLoopBackOff, so the rollout is stuck.`
    : updated === REPLICAS
      ? `statefulset rolling update complete ${REPLICAS} pods at revision db-${templateHash(current.image)}...`
      : partition > 0 && updated >= due && sim.pods.every((p) => p.state === 'Running')
        ? `partitioned roll out complete: ${updated} new pods have been updated...`
        : `Waiting for partitioned roll out to finish: ${updated} out of ${due} new pods have been updated...`

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Stepper label="partition" value={partition} min={0} max={REPLICAS} onChange={setPartition} />
        <span className="sto-muted sto-small">
          pods db-{partition}…db-{REPLICAS - 1} take the new template{partition === REPLICAS ? ' (none)' : ''}
        </span>
      </div>

      <div className="sto-upd">
        {sim.pods.map((p) => {
          const r = sim.revs.find((x) => x.n === p.rev)!
          return (
            <div key={p.ord} className={`sto-upd-slot${p.ord >= partition ? ' is-open' : ''}`}>
              <AnimatePresence mode="popLayout">
                <motion.button
                  type="button"
                  key={p.gen}
                  className={`sto-spod is-${p.state.toLowerCase()}${p.rev === sim.update ? ' is-current' : ''}`}
                  title={`Delete db-${p.ord}`}
                  onClick={() => kill(p.ord)}
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: p.state === 'Terminating' ? 0.45 : 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                >
                  <span className="sto-mono sto-spod-name">db-{p.ord}</span>
                  <span className="sto-small">{p.state}</span>
                  <span className="sto-mono sto-small sto-muted">{r.image}</span>
                </motion.button>
              </AnimatePresence>
            </div>
          )
        })}
        <div className="sto-partition" style={{ left: `${(partition / REPLICAS) * 100}%` }} aria-hidden="true">
          <span>partition {partition}</span>
        </div>
      </div>

      <div className={`wl-status sto-status${crashing ? ' is-bad' : updated === REPLICAS ? ' is-good' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl rollout status statefulset/db</span>
        <span>{status}</span>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => rollOut(false)}>
          Roll out <small>new version</small>
        </button>
        <button type="button" className="is-bad" onClick={() => rollOut(true)}>
          Roll out a crashing build
        </button>
        <button type="button" disabled={!current.broken} onClick={revert}>
          Revert template
        </button>
        <button type="button" className="is-quiet" onClick={() => (setPartition(0), setSim(initial()))}>
          Reset
        </button>
      </div>
      <p className="sto-hint sto-muted">Click a pod to delete it.{crashing && !current.broken ? ' The template is fixed, but the controller is still waiting on the crashing pod: delete it.' : ''}</p>

      <EventLog events={sim.events} empty="Set a partition, then roll out a new version." />
    </div>
  )
}
