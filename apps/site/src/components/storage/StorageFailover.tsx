import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type Kind = 'local' | 'zonal' | 'regional' | 'share'
type Failure = 'none' | 'node-1' | 'zone-a'

const NODES = [
  { name: 'node-1', zone: 'a' },
  { name: 'node-2', zone: 'a' },
  { name: 'node-3', zone: 'b' },
] as const

const LABEL: Record<Kind, string> = { local: 'local disk', zonal: 'zonal cloud disk', regional: 'regional disk', share: 'file share' }

/** The nodes a pod using this storage may run on: the PV's node affinity. */
function reach(kind: Kind, node: (typeof NODES)[number]) {
  if (kind === 'local') return node.name === 'node-1'
  if (kind === 'zonal') return node.zone === 'a'
  return true
}

function down(failure: Failure, node: (typeof NODES)[number]) {
  return failure === 'node-1' ? node.name === 'node-1' : failure === 'zone-a' ? node.zone === 'a' : false
}

function placement(kind: Kind, failure: Failure) {
  const fits = NODES.filter((n) => !down(failure, n) && reach(kind, n))
  if (fits.length) {
    const target = fits[0]
    const moved = target.name !== 'node-1'
    const note = !moved
      ? 'The pod runs on node-1 and reads its volume.'
      : kind === 'regional' && target.zone === 'b'
        ? `Once the old pod is cleared off zone-a, the replacement lands on ${target.name}. The disk was copied to zone-b on every write, so it attaches there with nothing lost.`
        : kind === 'share'
          ? `Once the old pod is cleared off node-1, the replacement lands on ${target.name} and mounts the same share over the network. Nothing needs detaching.`
          : `Once the old pod is cleared off node-1, the replacement lands on ${target.name}. The disk must be detached from node-1 first, which a dead node can't confirm, so this can take minutes.`
    return { node: target.name, tone: moved ? 'good' : undefined, note }
  }
  const tainted = NODES.filter((n) => down(failure, n)).length
  const conflict = NODES.length - tainted
  const reason = `0/3 nodes are available: ${tainted} node(s) had untolerated taint {node.kubernetes.io/unreachable: }, ${conflict} node(s) had volume node affinity conflict.`
  const note =
    kind === 'local'
      ? "The data is on node-1's own disk. No other node can reach it, so the pod waits for node-1. If that disk is gone, so is the data."
      : 'The disk lives in zone-a. Nodes in zone-b cannot attach it, so the pod waits for zone-a to come back.'
  return { node: null, tone: 'bad', note, reason }
}

function DiskIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
    </svg>
  )
}

/**
 * Where a stateful pod can go when a node or a zone fails, for four kinds of storage. Lessons use it as
 * <StorageFailover />.
 */
export function StorageFailover() {
  const [kind, setKind] = useState<Kind>('local')
  const [failure, setFailure] = useState<Failure>('none')
  const p = placement(kind, failure)

  const pod = (
    <motion.div layoutId="sto-fo-pod" className={`sto-zpod${p.node ? ' is-running' : ' is-pending is-stuck'}`} transition={{ type: 'spring', stiffness: 140, damping: 20 }}>
      <span className="sto-mono">db</span>
      <span className="sto-small">{p.node ? 'Running' : 'Pending'}</span>
    </motion.div>
  )

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Segment label="volume" value={kind} options={['local', 'zonal', 'regional', 'share'] as const} format={(k) => LABEL[k]} onChange={setKind} />
      </div>
      <div className="dg-controls">
        <Segment label="failure" value={failure} options={['none', 'node-1', 'zone-a'] as const} format={(f) => (f === 'none' ? 'none' : f === 'node-1' ? 'node-1 dies' : 'zone-a outage')} onChange={setFailure} />
      </div>

      <LayoutGroup id="sto-fo">
        <AnimatePresence>
          {kind === 'share' && (
            <motion.div className="sto-region" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <DiskIcon />
              <span className="sto-mono">file share · served across the region · RWX</span>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="sto-fo-zones">
          {(['a', 'b'] as const).map((zone) => {
            const nodes = NODES.filter((n) => n.zone === zone)
            const zoneDown = failure === 'zone-a' && zone === 'a'
            return (
              <section key={zone} className={`sto-fo-zone is-${zone}${zoneDown ? ' is-down' : ''}`}>
                <header>
                  <span className="sto-kind">zone-{zone}</span>
                  {zoneDown && <span className="sto-tag is-bad">outage</span>}
                </header>
                <div className="sto-fo-nodes">
                  {nodes.map((n) => {
                    const isDown = down(failure, n)
                    return (
                      <div key={n.name} className={`sto-fo-node${isDown ? ' is-down' : ''}${reach(kind, n) ? '' : ' is-unreachable'}`}>
                        <div className="sto-fo-node-head">
                          <span className="sto-mono">{n.name}</span>
                          <span className="sto-small">{isDown ? 'NotReady' : 'Ready'}</span>
                        </div>
                        <div className="sto-znode-slot">{p.node === n.name && pod}</div>
                        <AnimatePresence>
                          {kind === 'local' && n.name === 'node-1' && (
                            <motion.div className={`sto-disk is-zone is-local${isDown ? ' is-bad' : ''}`} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                              <DiskIcon />
                              <span className="sto-mono">local NVMe</span>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    )
                  })}
                </div>
                <AnimatePresence>
                  {(kind === 'regional' || (kind === 'zonal' && zone === 'a')) && (
                    <motion.div
                      className={`sto-disk is-zone${zoneDown ? ' is-bad' : ''}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                    >
                      <DiskIcon />
                      <span className="sto-mono">{kind === 'zonal' ? 'disk vol-0a4f' : 'regional disk · replica'}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>
            )
          })}
        </div>

        <div className="sto-unsched">
          <span className="sto-caption">Unscheduled</span>
          <div className="sto-znode-slot">{!p.node && pod}</div>
        </div>
      </LayoutGroup>

      <div className={`sto-outcome${p.tone ? ` is-${p.tone}` : ''}`} aria-live="polite">
        {p.reason && <span className="sto-mono sto-small">FailedScheduling: {p.reason}</span>}
        <span>{p.note}</span>
      </div>
    </div>
  )
}
