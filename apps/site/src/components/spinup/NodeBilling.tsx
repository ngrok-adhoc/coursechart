import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment, Stepper } from '../workloads/ui'

const NODE = 4
const RESERVED = 0.5
const SIZES = [0.5, 1, 1.5] as const

/** First-fit packing of equal pods onto nodes with NODE - RESERVED vCPU free each. */
function pack(pods: number, size: number) {
  const perNode = Math.floor((NODE - RESERVED) / size)
  const nodes: number[] = []
  for (let left = pods; left > 0; left -= perNode) nodes.push(Math.min(perNode, left))
  return nodes
}

const cpu = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} vCPU`

/**
 * The same pods billed two ways. With node pools you pay for every node, including the room your pods don't use.
 * With per-pod billing you pay for what the pods request. Add pods and change their size to watch the gap move.
 */
export function NodeBilling() {
  const [pods, setPods] = useState(5)
  const [size, setSize] = useState<(typeof SIZES)[number]>(1)
  const nodes = pack(pods, size)
  const requested = pods * size
  const nodePaid = nodes.length * NODE
  const idle = nodePaid - requested - nodes.length * RESERVED

  return (
    <div className="dg sp sp-bill">
      <div className="dg-controls">
        <Stepper label="pods" value={pods} min={1} max={10} onChange={setPods} />
        <Segment label="each requests" value={size} options={SIZES} onChange={setSize} format={(v) => `${v} vCPU`} />
      </div>

      <div className="sp-bill-cols">
        <section className="sp-panel" aria-label="Node pool billing">
          <div className="sp-panel-head">
            <span>pay per node</span>
            <span className="sp-dim">node pools · node groups</span>
          </div>
          <div className="sp-bill-body">
            <div className="sp-bill-nodes">
              <AnimatePresence initial={false}>
                {nodes.map((count, i) => (
                  <motion.div key={i} className="sp-bill-node" layout initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                    <span className="sp-bill-label">node-{i + 1}</span>
                    <div className="sp-bill-bar" aria-label={`${count} pods on node-${i + 1}`}>
                      <span className="sp-bill-res" style={{ flexBasis: `${(RESERVED / NODE) * 100}%` }} />
                      <AnimatePresence initial={false}>
                        {Array.from({ length: count }, (_, k) => (
                          <motion.span
                            key={k}
                            className="sp-bill-pod"
                            layout
                            initial={{ opacity: 0, scaleX: 0 }}
                            animate={{ opacity: 1, scaleX: 1, flexBasis: `${(size / NODE) * 100}%` }}
                            exit={{ opacity: 0, scaleX: 0 }}
                          />
                        ))}
                      </AnimatePresence>
                      <span className="sp-bill-idle" />
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
            <dl className="sp-bill-sum">
              <dt>you pay for</dt>
              <dd>
                {nodes.length} × {NODE} = <strong>{cpu(nodePaid)}</strong>
              </dd>
              <dt>paid but idle</dt>
              <dd className={idle > 0 ? 'is-warn' : undefined}>{cpu(idle)}</dd>
            </dl>
          </div>
        </section>

        <section className="sp-panel" aria-label="Per-pod billing">
          <div className="sp-panel-head">
            <span>pay per pod</span>
            <span className="sp-dim">Autopilot · Fargate</span>
          </div>
          <div className="sp-bill-body">
            <div className="sp-bill-stack">
              <AnimatePresence initial={false}>
                {Array.from({ length: pods }, (_, k) => (
                  <motion.span
                    key={k}
                    className="sp-bill-pod is-free"
                    layout
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1, width: `${size * 38}px` }}
                    exit={{ opacity: 0, scale: 0.6 }}
                  />
                ))}
              </AnimatePresence>
            </div>
            <p className="sp-bill-hint sp-dim">The provider finds room for each pod. Nodes are its problem.</p>
            <dl className="sp-bill-sum">
              <dt>you pay for</dt>
              <dd>
                {pods} × {size} = <strong>{cpu(requested)}</strong>
              </dd>
              <dt>paid but idle</dt>
              <dd>0 vCPU</dd>
            </dl>
          </div>
        </section>
      </div>

      <div className="sp-legend" aria-hidden>
        <span>
          <i className="sp-key is-pod" /> pod request
        </span>
        <span>
          <i className="sp-key is-res" /> system reserved
        </span>
        <span>
          <i className="sp-key is-idle" /> empty, still paid for
        </span>
      </div>
      <p className="dg-note">
        Units, not prices: per-pod and per-node rates differ, so price your real workload both ways. Memory is billed the same way as CPU.
      </p>
    </div>
  )
}
