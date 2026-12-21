import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Stepper, suffix, useInterval } from '../workloads/ui'

/** Each tick is ten seconds of cluster time, the autoscaler's default scan interval. */
const STEP_S = 10
const TICK_MS = 240
const ALLOC = 2000
const POD = 500
const MAX_NODES = 5
const MIN_NODES = 1
const BOOT_TICKS = 6
/** --scale-down-unneeded-time defaults to 10 minutes. */
const UNNEEDED_TICKS = 60

interface Node {
  name: string
  bootLeft: number
  unneeded: number
  draining: boolean
}

interface Pod {
  id: string
  node: string | null
}

interface Sim {
  tick: number
  nodes: Node[]
  pods: Pod[]
  events: LogEntry[]
  nextEvent: number
}

const nodeName = () => `pool-a-${suffix(4)}`

function initial(): Sim {
  const nodes = [nodeName(), nodeName()].map((name) => ({ name, bootLeft: 0, unneeded: 0, draining: false }))
  const pods = Array.from({ length: 4 }, (_, i) => ({ id: suffix(), node: nodes[i % 2].name }))
  return { tick: 0, nodes, pods, events: [], nextEvent: 0 }
}

const clock = (tick: number) => {
  const s = tick * STEP_S
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
}

function log(s: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...s, events: [{ id: s.nextEvent, at: clock(s.tick), text, tone }, ...s.events].slice(0, 5), nextEvent: s.nextEvent + 1 }
}

const usedOn = (pods: Pod[], node: string) => pods.filter((p) => p.node === node).length * POD
const ready = (n: Node) => n.bootLeft === 0 && !n.draining

function step(sim: Sim, replicas: number): Sim {
  let s: Sim = { ...sim, tick: sim.tick + 1 }

  // The Deployment: create or delete pods to match replicas. New pods start unscheduled.
  if (s.pods.length < replicas) s = { ...s, pods: [...s.pods, ...Array.from({ length: replicas - s.pods.length }, () => ({ id: suffix(), node: null }))] }
  if (s.pods.length > replicas) s = { ...s, pods: [...s.pods.filter((p) => !p.node), ...s.pods.filter((p) => p.node)].slice(s.pods.length - replicas) }

  // Nodes finish booting.
  s = { ...s, nodes: s.nodes.map((n) => (n.bootLeft > 0 ? { ...n, bootLeft: n.bootLeft - 1 } : n)) }
  for (const n of sim.nodes) if (n.bootLeft === 1) s = log(s, `Node ${n.name} is Ready`)

  // The scheduler: place each pending pod on the ready node with the most room left, by requests.
  let pods = s.pods
  for (const p of pods.filter((x) => !x.node)) {
    const fits = s.nodes.filter((n) => ready(n) && usedOn(pods, n.name) + POD <= ALLOC).sort((a, b) => usedOn(pods, a.name) - usedOn(pods, b.name))
    if (fits.length) pods = pods.map((x) => (x.id === p.id ? { ...x, node: fits[0].name } : x))
  }
  s = { ...s, pods }

  // The autoscaler, scale up: pending pods that no node can take, and no new node already on its way.
  const pending = s.pods.filter((p) => !p.node).length
  const booting = s.nodes.some((n) => n.bootLeft > 0)
  if (pending && !booting) {
    const want = Math.min(MAX_NODES - s.nodes.length, Math.ceil((pending * POD) / ALLOC))
    if (want > 0) {
      const add = Array.from({ length: want }, () => ({ name: nodeName(), bootLeft: BOOT_TICKS, unneeded: 0, draining: false }))
      s = log({ ...s, nodes: [...s.nodes, ...add] }, `TriggeredScaleUp: pool-a ${s.nodes.length}->${s.nodes.length + want} (max: ${MAX_NODES})`, 'good')
    } else {
      const msg = `NotTriggerScaleUp: pool-a is at its max size ${MAX_NODES}`
      if (s.events[0]?.text !== msg) s = log(s, msg, 'warn')
    }
  }

  // Scale down: a node whose pods' requests are under half its allocatable, and whose pods fit elsewhere, is unneeded.
  if (!pending) {
    const readyNodes = s.nodes.filter(ready)
    s = {
      ...s,
      nodes: s.nodes.map((n) => {
        if (!ready(n) || readyNodes.length <= MIN_NODES) return { ...n, unneeded: 0 }
        const used = usedOn(s.pods, n.name)
        const others = readyNodes.filter((o) => o.name !== n.name).reduce((sum, o) => sum + (ALLOC - usedOn(s.pods, o.name)), 0)
        const unneeded = used < ALLOC / 2 && used <= others
        return { ...n, unneeded: unneeded ? n.unneeded + 1 : 0 }
      }),
    }
    const victim = s.nodes.find((n) => n.unneeded >= UNNEEDED_TICKS)
    if (victim) {
      const moved = s.pods.filter((p) => p.node === victim.name).length
      s = log(
        {
          ...s,
          nodes: s.nodes.filter((n) => n.name !== victim.name),
          pods: s.pods.map((p) => (p.node === victim.name ? { ...p, node: null } : p)),
        },
        `ScaleDown: drained ${victim.name} (${moved} pod${moved === 1 ? '' : 's'} rescheduled) and removed it`,
        'warn',
      )
    }
  }
  return s
}

/**
 * A node group with the Cluster Autoscaler watching it. Raise replicas past what the nodes can hold and pods go
 * Pending until a new node boots; lower them and, ten minutes later, an underused node is drained and removed.
 */
export function NodeAutoscaler() {
  const [replicas, setReplicas] = useState(4)
  const [sim, setSim] = useState(initial)
  useInterval(() => setSim((s) => step(s, replicas)), TICK_MS)

  const pending = sim.pods.filter((p) => !p.node)

  return (
    <div className="dg res">
      <div className="dg-controls">
        <Stepper label="replicas" value={replicas} min={1} max={22} onChange={setReplicas} />
        <span className="res-muted res-mono">each pod requests {POD}m · nodes have {ALLOC}m allocatable · max {MAX_NODES} nodes</span>
        <span className="res-mono res-clock"><span className="res-muted">elapsed</span> {clock(sim.tick)}</span>
      </div>

      <div className="res-pending" aria-live="polite">
        <span className="res-kind">Pending</span>
        <AnimatePresence initial={false}>
          {pending.map((p) => (
            <motion.span key={p.id} layoutId={`ca-${p.id}`} className="res-ca-pod is-pending" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} />
          ))}
        </AnimatePresence>
        {!pending.length && <span className="res-muted res-mono">none</span>}
      </div>

      <motion.div layout className="res-ca-nodes">
        <AnimatePresence initial={false} mode="popLayout">
          {sim.nodes.map((n) => {
            const pods = sim.pods.filter((p) => p.node === n.name)
            const used = pods.length * POD
            return (
              <motion.section
                key={n.name}
                layout
                className={`res-ca-node${n.bootLeft ? ' is-booting' : ''}${n.unneeded ? ' is-unneeded' : ''}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8, filter: 'blur(4px)' }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              >
                <header>
                  <span className="res-mono">{n.name}</span>
                  <span className="res-muted">{n.bootLeft ? 'booting' : `${Math.round((used / ALLOC) * 100)}% requested`}</span>
                </header>
                <div className="res-ca-slots">
                  {Array.from({ length: ALLOC / POD }, (_, i) => (
                    <span key={i} className="res-ca-slot">
                      {pods[i] && <motion.span layoutId={`ca-${pods[i].id}`} className="res-ca-pod" transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} />}
                    </span>
                  ))}
                </div>
                <div className="res-ca-timer" aria-hidden={!n.unneeded}>
                  {n.unneeded > 0 && (
                    <>
                      <span className="res-ca-timer-bar">
                        <span style={{ width: `${(n.unneeded / UNNEEDED_TICKS) * 100}%` }} />
                      </span>
                      <span className="res-muted">unneeded {clock(n.unneeded)} of 10m</span>
                    </>
                  )}
                </div>
              </motion.section>
            )
          })}
        </AnimatePresence>
      </motion.div>

      <div className="dg-actions">
        <button type="button" onClick={() => setReplicas(14)}>
          Scale to 14
        </button>
        <button type="button" onClick={() => setReplicas(3)}>
          Scale to 3
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setReplicas(4)
            setSim(initial())
          }}
        >
          Reset
        </button>
      </div>
      <EventLog events={sim.events} empty="Scale the Deployment past what two nodes can hold." />
    </div>
  )
}
