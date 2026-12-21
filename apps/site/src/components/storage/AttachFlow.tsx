import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useState } from 'react'
import { useInterval } from '../workloads/ui'

type NodeName = 'node-1' | 'node-2'

interface NodeState {
  device: boolean
  staged: boolean
  pod?: { name: string; state: 'ContainerCreating' | 'Running' | 'Terminating'; mounted: boolean; warn?: string }
}

interface Frame {
  actor: string
  call?: string
  text: string
  disk: 'backend' | NodeName
  nodes: Record<NodeName, NodeState>
  /** The VolumeAttachment object, when one exists. */
  attachment?: { node: NodeName; attached: boolean }
}

const empty: NodeState = { device: false, staged: false }

const FRAMES: Frame[] = [
  {
    actor: 'You',
    text: 'The claim data is Bound to a PV backed by a cloud disk. The disk exists, but no machine has it plugged in yet.',
    disk: 'backend',
    nodes: { 'node-1': empty, 'node-2': empty },
  },
  {
    actor: 'Scheduler',
    text: 'A pod that mounts the claim is scheduled to node-1. It sits in ContainerCreating until its volume is ready.',
    disk: 'backend',
    nodes: { 'node-1': { ...empty, pod: { name: 'db-7c9d4', state: 'ContainerCreating', mounted: false } }, 'node-2': empty },
  },
  {
    actor: 'Attach/detach controller',
    call: 'VolumeAttachment → ControllerPublishVolume',
    text: 'The controller records the wish as a VolumeAttachment object. The CSI driver asks the cloud to attach the disk to node-1, where it appears as a block device.',
    disk: 'node-1',
    attachment: { node: 'node-1', attached: true },
    nodes: { 'node-1': { device: true, staged: false, pod: { name: 'db-7c9d4', state: 'ContainerCreating', mounted: false } }, 'node-2': empty },
  },
  {
    actor: 'kubelet on node-1',
    call: 'NodeStageVolume',
    text: 'The kubelet asks the driver to stage the device: format it if it is blank, then mount it once in a node-wide staging directory.',
    disk: 'node-1',
    attachment: { node: 'node-1', attached: true },
    nodes: { 'node-1': { device: true, staged: true, pod: { name: 'db-7c9d4', state: 'ContainerCreating', mounted: false } }, 'node-2': empty },
  },
  {
    actor: 'kubelet on node-1',
    call: 'NodePublishVolume',
    text: "The driver bind-mounts the staged filesystem into the pod's directory. The runtime mounts it at /data in the container, and the pod starts.",
    disk: 'node-1',
    attachment: { node: 'node-1', attached: true },
    nodes: { 'node-1': { device: true, staged: true, pod: { name: 'db-7c9d4', state: 'Running', mounted: true } }, 'node-2': empty },
  },
  {
    actor: 'You',
    text: 'node-1 is drained. The old pod terminates and its replacement lands on node-2, but the disk is still plugged into node-1.',
    disk: 'node-1',
    attachment: { node: 'node-1', attached: true },
    nodes: {
      'node-1': { device: true, staged: true, pod: { name: 'db-7c9d4', state: 'Terminating', mounted: true } },
      'node-2': { ...empty, pod: { name: 'db-k2x8p', state: 'ContainerCreating', mounted: false, warn: 'FailedAttachVolume: still attached to node-1' } },
    },
  },
  {
    actor: 'kubelet on node-1',
    call: 'NodeUnpublishVolume, NodeUnstageVolume',
    text: 'Once the old containers have stopped, the kubelet undoes both mounts, so every write is flushed to the disk.',
    disk: 'node-1',
    attachment: { node: 'node-1', attached: true },
    nodes: {
      'node-1': { device: true, staged: false },
      'node-2': { ...empty, pod: { name: 'db-k2x8p', state: 'ContainerCreating', mounted: false, warn: 'FailedAttachVolume: still attached to node-1' } },
    },
  },
  {
    actor: 'Attach/detach controller',
    call: 'ControllerUnpublishVolume',
    text: 'With nothing on node-1 using it, the controller detaches the disk from node-1.',
    disk: 'backend',
    nodes: { 'node-1': empty, 'node-2': { ...empty, pod: { name: 'db-k2x8p', state: 'ContainerCreating', mounted: false } } },
  },
  {
    actor: 'Attach/detach controller',
    call: 'ControllerPublishVolume',
    text: 'Now it can attach the same disk to node-2.',
    disk: 'node-2',
    attachment: { node: 'node-2', attached: true },
    nodes: { 'node-1': empty, 'node-2': { device: true, staged: false, pod: { name: 'db-k2x8p', state: 'ContainerCreating', mounted: false } } },
  },
  {
    actor: 'kubelet on node-2',
    call: 'NodeStageVolume, NodePublishVolume',
    text: "node-2's kubelet stages and publishes it. The disk already has a filesystem, so nothing is formatted, and the new pod sees the old pod's files at /data.",
    disk: 'node-2',
    attachment: { node: 'node-2', attached: true },
    nodes: { 'node-1': empty, 'node-2': { device: true, staged: true, pod: { name: 'db-k2x8p', state: 'Running', mounted: true } } },
  },
]

function Disk({ device }: { device?: boolean }) {
  return (
    <motion.div layoutId="sto-attach-disk" className="sto-disk" transition={{ type: 'spring', stiffness: 120, damping: 18 }}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <ellipse cx="12" cy="6" rx="8" ry="3" />
        <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
        <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
      </svg>
      <span className="sto-mono">vol-0a4f</span>
      {device && <span className="sto-small sto-muted">as /dev/nvme1n1</span>}
    </motion.div>
  )
}

/**
 * The steps between a Bound claim and files at /data: attach, stage and publish, then the reverse when the pod moves to
 * another node. Lessons use it as <AttachFlow />.
 */
export function AttachFlow() {
  const [step, setStep] = useState(0)
  const [auto, setAuto] = useState(false)
  const frame = FRAMES[step]
  const last = step === FRAMES.length - 1

  useInterval(
    () => {
      if (last) setAuto(false)
      else setStep((s) => s + 1)
    },
    auto ? 2400 : null,
  )

  return (
    <div className="dg sto">
      <LayoutGroup id="sto-attach">
        <div className="sto-backend">
          <span className="sto-kind">Cloud storage · zone a</span>
          <div className="sto-slot">{frame.disk === 'backend' && <Disk />}</div>
          <AnimatePresence>
            {frame.attachment && (
              <motion.span key={frame.attachment.node} className="sto-tag is-accent sto-va" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                VolumeAttachment → {frame.attachment.node}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="sto-attach-nodes">
          {(['node-1', 'node-2'] as const).map((name) => {
            const n = frame.nodes[name]
            return (
              <section key={name} className={`sto-anode${frame.disk === name ? ' is-attached' : ''}`}>
                <header>
                  <span className="sto-kind">Node</span>
                  <span className="sto-mono">{name}</span>
                </header>
                <div className={`sto-layer${n.device ? ' is-on' : ''}`}>
                  <span className="sto-layer-label">device</span>
                  <div className="sto-slot">{frame.disk === name ? <Disk device /> : <span className="sto-muted sto-small">no disk</span>}</div>
                </div>
                <div className={`sto-layer${n.staged ? ' is-on' : ''}`}>
                  <span className="sto-layer-label">staged</span>
                  <span className="sto-mono sto-small">{n.staged ? '…/csi/…/globalmount (ext4)' : 'not mounted'}</span>
                </div>
                <div className={`sto-layer${n.pod?.mounted ? ' is-on' : ''}`}>
                  <span className="sto-layer-label">pod</span>
                  <AnimatePresence mode="popLayout">
                    {n.pod ? (
                      <motion.div
                        key={n.pod.name}
                        className={`sto-apod is-${n.pod.state.toLowerCase()}`}
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: n.pod.state === 'Terminating' ? 0.55 : 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.8 }}
                      >
                        <span className="sto-mono">{n.pod.name}</span>
                        <span className="sto-small">{n.pod.state}</span>
                        <span className="sto-mono sto-small sto-muted">{n.pod.mounted ? '/data ✓' : '/data …'}</span>
                      </motion.div>
                    ) : (
                      <span className="sto-muted sto-small">no pod</span>
                    )}
                  </AnimatePresence>
                </div>
                {n.pod?.warn && <div className="sto-warn">{n.pod.warn}</div>}
              </section>
            )
          })}
        </div>
      </LayoutGroup>

      <div className="sto-step" aria-live="polite">
        <div className="sto-step-head">
          <span className="sto-step-n">
            {step + 1}/{FRAMES.length}
          </span>
          <span className="sto-step-actor">{frame.actor}</span>
          {frame.call && <span className="sto-mono sto-step-call">{frame.call}</span>}
        </div>
        <p>{frame.text}</p>
        <div className="sto-dots" aria-hidden="true">
          {FRAMES.map((_, i) => (
            <span key={i} className={i === step ? 'is-on' : i < step ? 'is-done' : undefined} />
          ))}
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </button>
        <button type="button" disabled={last} onClick={() => setStep(step + 1)}>
          Next step
        </button>
        <button type="button" className="is-quiet" aria-pressed={auto} onClick={() => (last ? (setStep(0), setAuto(true)) : setAuto(!auto))}>
          {auto ? 'Pause' : last ? 'Replay' : 'Play'}
        </button>
      </div>
    </div>
  )
}
