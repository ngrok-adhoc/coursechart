import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, suffix, useInterval } from './ui'

type NodeState = 'joining' | 'ready'
type PodState = 'starting' | 'running' | 'terminating'
type Selector = 'none' | 'disktype=ssd'

interface Node {
  name: string
  ssd: boolean
  controlPlane: boolean
  state: NodeState
}

interface Pod {
  name: string
  node: string
  version: number
  state: PodState
}

interface Sim {
  nodes: Node[]
  pods: Pod[]
  version: number
  joined: number
  events: LogEntry[]
  nextEvent: number
}

const DS = 'log-agent'
const TICK_MS = 750

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

function initial(): Sim {
  const nodes: Node[] = [
    { name: 'control-plane', ssd: true, controlPlane: true, state: 'ready' },
    { name: 'worker-1', ssd: true, controlPlane: false, state: 'ready' },
    { name: 'worker-2', ssd: false, controlPlane: false, state: 'ready' },
    { name: 'worker-3', ssd: true, controlPlane: false, state: 'ready' },
  ]
  const pods = nodes.filter((n) => !n.controlPlane).map((n) => ({ name: `${DS}-${suffix()}`, node: n.name, version: 1, state: 'running' as const }))
  return { nodes, pods, version: 1, joined: 3, events: [], nextEvent: 0 }
}

/** Why a node gets no daemon pod, or null when it should run one. */
function ineligible(node: Node, selector: Selector, tolerateControlPlane: boolean) {
  if (selector === 'disktype=ssd' && !node.ssd) return 'no disktype=ssd label'
  if (node.controlPlane && !tolerateControlPlane) return 'tainted control-plane:NoSchedule'
  return null
}

/** One pass of the DaemonSet controller and the kubelets. Rolling updates replace at most one node's pod at a time (maxUnavailable 1). */
function tick(sim: Sim, selector: Selector, tolerate: boolean): Sim {
  let next: Sim = { ...sim, pods: sim.pods.filter((p) => p.state !== 'terminating').map((p) => (p.state === 'starting' ? { ...p, state: 'running' } : p)) }

  for (const n of sim.nodes) {
    if (n.state !== 'joining') continue
    next = log({ ...next, nodes: next.nodes.map((m) => (m.name === n.name ? { ...m, state: 'ready' } : m)) }, `Node ${n.name} is Ready`)
  }

  const podOn = (node: string) => next.pods.find((p) => p.node === node)
  for (const n of sim.nodes) {
    const pod = podOn(n.name)
    const why = ineligible(n, selector, tolerate)
    if (n.state === 'ready' && !why && !pod) {
      const fresh: Pod = { name: `${DS}-${suffix()}`, node: n.name, version: sim.version, state: 'starting' }
      next = log({ ...next, pods: [...next.pods, fresh] }, `Created ${fresh.name} on ${n.name}`, 'good')
    } else if (why && pod) {
      next = log({ ...next, pods: next.pods.map((p) => (p === pod ? { ...p, state: 'terminating' } : p)) }, `Deleted ${pod.name}: ${n.name} has ${why}`, 'bad')
    }
  }

  // Rolling update: only start replacing another node's pod while every eligible node has a running, up-to-date one or the old one.
  const eligible = next.nodes.filter((n) => n.state === 'ready' && !ineligible(n, selector, tolerate))
  const unavailable = eligible.filter((n) => podOn(n.name)?.state !== 'running').length
  const outdated = eligible.map((n) => podOn(n.name)).find((p) => p && p.state === 'running' && p.version < sim.version)
  if (unavailable === 0 && outdated) {
    next = log({ ...next, pods: next.pods.map((p) => (p === outdated ? { ...p, state: 'terminating' } : p)) }, `Updating ${outdated.node}: deleted ${outdated.name} (v${outdated.version})`, 'warn')
  }
  return next
}

/**
 * A DaemonSet following nodes: add and remove nodes, restrict it with a nodeSelector or a taint, and roll out a new
 * version one node at a time. Lessons use it as <DaemonSetNodes />.
 */
export function DaemonSetNodes() {
  const [sim, setSim] = useState(initial)
  const [selector, setSelector] = useState<Selector>('none')
  const [tolerate, setTolerate] = useState(false)

  useInterval(() => setSim((s) => tick(s, selector, tolerate)), TICK_MS)

  const addNode = () =>
    setSim((s) => {
      const n = s.joined + 1
      const node: Node = { name: `worker-${n}`, ssd: n % 2 === 0, controlPlane: false, state: 'joining' }
      return log({ ...s, joined: n, nodes: [...s.nodes, node] }, `Node ${node.name} joined the cluster`)
    })
  const removeNode = (name: string) =>
    setSim((s) => {
      const pod = s.pods.find((p) => p.node === name)
      const next = log({ ...s, nodes: s.nodes.filter((n) => n.name !== name), pods: s.pods.filter((p) => p.node !== name) }, `Node ${name} was removed`, 'bad')
      return pod ? log(next, `Garbage collected ${pod.name} with its node`, 'bad') : next
    })
  const rollOut = () => setSim((s) => log({ ...s, version: s.version + 1 }, `Template changed to v${s.version + 1}: rolling update, maxUnavailable 1`, 'warn'))

  const desired = sim.nodes.filter((n) => n.state === 'ready' && !ineligible(n, selector, tolerate)).length
  const current = sim.pods.filter((p) => p.state !== 'terminating').length
  const ready = sim.pods.filter((p) => p.state === 'running').length
  const updated = sim.pods.filter((p) => p.state !== 'terminating' && p.version === sim.version).length

  return (
    <div className="dg wl">
      <div className="dg-controls">
        <Segment label="nodeSelector" value={selector} options={['none', 'disktype=ssd'] as const} onChange={setSelector} />
        <label className="dg-field dg-check">
          <input type="checkbox" checked={tolerate} onChange={(e) => setTolerate(e.target.checked)} />
          <span>Tolerate the control-plane taint</span>
        </label>
      </div>

      <div className="wl-dsstats wl-mono" aria-live="polite">
        <span>
          DESIRED <b>{desired}</b>
        </span>
        <span>
          CURRENT <b>{current}</b>
        </span>
        <span>
          READY <b>{ready}</b>
        </span>
        <span>
          UP-TO-DATE <b>{updated}</b>
        </span>
      </div>

      <motion.div layout className="wl-nodes">
        <AnimatePresence mode="popLayout">
          {sim.nodes.map((n) => {
            const pod = sim.pods.find((p) => p.node === n.name)
            const why = ineligible(n, selector, tolerate)
            return (
              <motion.div
                layout
                key={n.name}
                className={`wl-node${n.state === 'joining' ? ' is-joining' : ''}${why ? ' is-skipped' : ''}`}
                initial={{ opacity: 0, scale: 0.85, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="wl-node-head">
                  <span className="wl-mono">{n.name}</span>
                  {!n.controlPlane && (
                    <button type="button" className="wl-x" aria-label={`Remove ${n.name}`} onClick={() => removeNode(n.name)}>
                      ×
                    </button>
                  )}
                </div>
                <div className="wl-node-tags">
                  <span className={`wl-label${n.ssd && selector !== 'none' ? ' is-match' : ''}`}>{n.ssd ? 'disktype=ssd' : 'disktype=hdd'}</span>
                  {n.controlPlane && <span className={`wl-label is-taint${tolerate ? ' is-tolerated' : ''}`}>NoSchedule</span>}
                </div>
                <div className="wl-node-slot">
                  <AnimatePresence mode="popLayout">
                    {pod && (
                      <motion.div
                        key={pod.name}
                        className={`wl-dspod is-${pod.state}${pod.version < sim.version ? ' is-old' : ''}`}
                        initial={{ opacity: 0, y: -18, scale: 0.7 }}
                        animate={{ opacity: pod.state === 'terminating' ? 0.35 : 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.6, filter: 'grayscale(1)' }}
                        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                      >
                        <span className="wl-pod-name">{pod.name.slice(DS.length + 1)}</span>
                        <span className="wl-muted">v{pod.version}</span>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {!pod && <span className="wl-muted wl-why">{n.state === 'joining' ? 'NotReady' : why ?? 'scheduling…'}</span>}
                </div>
              </motion.div>
            )
          })}
          <motion.button layout key="add" type="button" className="wl-node wl-addnode" onClick={addNode} disabled={sim.nodes.length >= 8}>
            <span aria-hidden>+</span>
            Add a node
          </motion.button>
        </AnimatePresence>
      </motion.div>

      <div className="dg-actions">
        <button type="button" onClick={rollOut}>
          Roll out <small>v{sim.version + 1}</small>
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setSelector('none')
            setTolerate(false)
            setSim(initial())
          }}
        >
          Reset
        </button>
      </div>

      <EventLog events={sim.events} empty="Add a node and the DaemonSet follows it." />
    </div>
  )
}
