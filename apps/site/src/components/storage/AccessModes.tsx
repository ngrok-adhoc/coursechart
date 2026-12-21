import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type Mode = 'ReadWriteOnce' | 'ReadOnlyMany' | 'ReadWriteMany' | 'ReadWriteOncePod'
type Backend = 'disk' | 'share'

const PODS = [
  { name: 'app-a', node: 'node-1' },
  { name: 'app-b', node: 'node-1' },
  { name: 'app-c', node: 'node-2' },
]

const SUPPORTS: Record<Backend, Mode[]> = {
  disk: ['ReadWriteOnce', 'ReadWriteOncePod'],
  share: ['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod'],
}

const SHORT: Record<Mode, string> = { ReadWriteOnce: 'RWO', ReadOnlyMany: 'ROX', ReadWriteMany: 'RWX', ReadWriteOncePod: 'RWOP' }

interface Outcome {
  state: 'Running' | 'ContainerCreating' | 'Pending'
  access?: 'read-write' | 'read-only'
  why?: string
}

function outcome(mode: Mode, backend: Backend, pod: number): Outcome {
  if (!SUPPORTS[backend].includes(mode)) return { state: 'Pending', why: 'claim is Pending: no volume can be provisioned' }
  const p = PODS[pod]
  switch (mode) {
    case 'ReadWriteOnce':
      return p.node === 'node-1' ? { state: 'Running', access: 'read-write' } : { state: 'ContainerCreating', why: 'FailedAttachVolume: the volume is attached to node-1' }
    case 'ReadWriteOncePod':
      return pod === 0
        ? { state: 'Running', access: 'read-write' }
        : { state: 'Pending', why: 'node has pod using PersistentVolumeClaim with the same name and ReadWriteOncePod access mode' }
    case 'ReadOnlyMany':
      return { state: 'Running', access: 'read-only' }
    case 'ReadWriteMany':
      return { state: 'Running', access: 'read-write' }
  }
}

/**
 * Three pods on two nodes share one claim. Pick an access mode and a kind of storage to see who gets to mount it.
 * Lessons use it as <AccessModes />.
 */
export function AccessModes() {
  const [mode, setMode] = useState<Mode>('ReadWriteOnce')
  const [backend, setBackend] = useState<Backend>('disk')
  const supported = SUPPORTS[backend].includes(mode)

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Segment label="accessModes" value={mode} options={['ReadWriteOnce', 'ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOncePod'] as const} format={(m) => SHORT[m]} onChange={setMode} />
        <Segment label="storage" value={backend} options={['disk', 'share'] as const} format={(b) => (b === 'disk' ? 'block disk' : 'file share')} onChange={setBackend} />
      </div>

      <div className={`sto-claimbar${supported ? '' : ' is-bad'}`}>
        <span className="sto-kind">PersistentVolumeClaim</span>
        <span className="sto-mono">shared</span>
        <span className="sto-tag is-accent">{mode}</span>
        <span className="sto-muted sto-small sto-push">
          {backend === 'disk' ? 'Like EBS or a persistent disk: attaches to one machine at a time' : 'Like NFS, EFS or Filestore: mounted over the network'}
        </span>
      </div>

      <div className="sto-am-nodes">
        {(['node-1', 'node-2'] as const).map((node) => (
          <section key={node} className="sto-am-node">
            <header>
              <span className="sto-kind">Node</span>
              <span className="sto-mono">{node}</span>
            </header>
            <div className="sto-am-pods">
              {PODS.map((p, i) => {
                if (p.node !== node) return null
                const o = outcome(mode, backend, i)
                return (
                  <motion.div key={p.name} layout className={`sto-am-pod is-${o.state.toLowerCase()}`}>
                    <div className="sto-am-top">
                      <span className="sto-mono">{p.name}</span>
                      <motion.span key={`${mode}-${backend}`} className="sto-small sto-am-state" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
                        {o.state}
                      </motion.span>
                    </div>
                    {o.access && <span className={`sto-am-access is-${o.access === 'read-only' ? 'ro' : 'rw'}`}>{o.access}</span>}
                    {o.why && <span className="sto-am-why">{o.why}</span>}
                  </motion.div>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      <p className="dg-note">
        {!supported
          ? `A block disk can only be plugged into one machine, so its driver doesn't offer ${mode}. The claim never binds and all three pods wait.`
          : mode === 'ReadWriteOnce'
            ? 'One node at a time. Both pods on node-1 share the volume. app-c waits until node-1 lets go of it.'
            : mode === 'ReadWriteOncePod'
              ? 'One pod in the whole cluster. The scheduler keeps the other two Pending, even app-b on the same node.'
              : mode === 'ReadOnlyMany'
                ? 'Every node may mount it, read-only. The mode only matches claims to volumes: mount it with readOnly: true to have the read-only part enforced.'
                : 'Every pod on every node reads and writes. The app must cope with concurrent writers.'}
      </p>
    </div>
  )
}
