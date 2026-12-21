import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type Policy = 'Background' | 'Foreground' | 'Orphan'

interface Obj {
  gone?: boolean
  deleting?: boolean
  finalizers: string[]
  /** The owner this object points at; null once the garbage collector removed the reference. */
  owner?: string | null
}
interface World {
  deploy: Obj
  rs: Obj
  pods: Obj[]
}
interface Frame {
  world: World
  log: string
  tone?: 'good' | 'warn' | 'bad'
  /** Stop here until the cleanup controller removes its finalizer. */
  wait?: boolean
}

const CLEANUP = 'example.com/cleanup'
const POD_NAMES = ['web-7f9c-x2k4q', 'web-7f9c-p8dzm', 'web-7f9c-lq6tw']
const STEP_MS = 1100

function initial(custom: boolean): World {
  return {
    deploy: { finalizers: custom ? [CLEANUP] : [] },
    rs: { finalizers: [], owner: 'Deployment web' },
    pods: POD_NAMES.map(() => ({ finalizers: [], owner: 'ReplicaSet web-7f9c' })),
  }
}

function plan(policy: Policy, custom: boolean): Frame[] {
  let w = initial(custom)
  const frames: Frame[] = []
  const push = (next: World, log: string, tone?: Frame['tone'], wait?: boolean) => {
    w = next
    frames.push({ world: next, log, tone, wait })
  }
  const without = (o: Obj, f: string) => ({ ...o, finalizers: o.finalizers.filter((x) => x !== f) })
  const gone: Obj = { gone: true, finalizers: [] }
  const releaseCleanup = () => {
    if (!custom) return
    push({ ...w, deploy: { ...w.deploy } }, `Terminating until the cleanup controller removes ${CLEANUP}.`, 'warn', true)
    push({ ...w, deploy: without(w.deploy, CLEANUP) }, `Cleanup done: ${CLEANUP} removed.`, 'good')
  }
  const deleteOwnerWhenEmpty = (log: string) => push({ ...w, deploy: gone }, log, 'bad')

  if (policy === 'Background') {
    if (custom) {
      push({ ...w, deploy: { ...w.deploy, deleting: true } }, 'DELETE accepted (202). deletionTimestamp is set, but a finalizer is still listed.')
      releaseCleanup()
      deleteOwnerWhenEmpty('No finalizers left, so the Deployment is removed.')
    } else {
      push({ ...w, deploy: gone }, 'DELETE returns. With no finalizers, the Deployment is removed at once.', 'bad')
    }
    push({ ...w, rs: gone }, 'Garbage collector: the ReplicaSet\'s owner no longer exists. Deleting it.', 'bad')
    push({ ...w, pods: w.pods.map(() => gone) }, 'Its pods lost their owner too. Deleting them.', 'bad')
    return frames
  }
  if (policy === 'Foreground') {
    push(
      { ...w, deploy: { ...w.deploy, deleting: true, finalizers: ['foregroundDeletion', ...w.deploy.finalizers] } },
      'deletionTimestamp set and foregroundDeletion added. The Deployment stays visible while its dependents go.',
    )
    push({ ...w, rs: { ...w.rs, deleting: true, finalizers: ['foregroundDeletion'] } }, 'The garbage collector deletes the ReplicaSet in the foreground too.')
    push({ ...w, pods: w.pods.map(() => gone) }, 'The pods have no dependents of their own, so they go first.', 'bad')
    push({ ...w, rs: gone }, 'No pods left: foregroundDeletion is removed and the ReplicaSet disappears.', 'bad')
    push({ ...w, deploy: without(w.deploy, 'foregroundDeletion') }, 'No dependents left: foregroundDeletion is removed from the Deployment.')
    releaseCleanup()
    deleteOwnerWhenEmpty('The finalizer list is empty, so the Deployment is removed last.')
    return frames
  }
  push(
    { ...w, deploy: { ...w.deploy, deleting: true, finalizers: ['orphan', ...w.deploy.finalizers] } },
    'deletionTimestamp set and the orphan finalizer added.',
  )
  push({ ...w, rs: { ...w.rs, owner: null } }, 'The garbage collector removes the ReplicaSet\'s ownerReference. It has no owner now.', 'warn')
  push({ ...w, deploy: without(w.deploy, 'orphan') }, 'Dependents orphaned: the orphan finalizer is removed.')
  releaseCleanup()
  deleteOwnerWhenEmpty('The Deployment is removed. The ReplicaSet and its pods keep running.')
  return frames
}

function Card({ kind, name, obj, small }: { kind: string; name: string; obj: Obj; small?: boolean }) {
  return (
    <motion.div
      layout
      className={`ot-card${small ? ' is-small' : ''}${obj.gone ? ' is-gone' : ''}${obj.deleting ? ' is-deleting' : ''}`}
      animate={{ opacity: obj.gone ? 0.35 : 1, scale: obj.gone ? 0.96 : 1 }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="ot-head">
        <span className="ot-kind">{kind}</span>
        <span className="ot-state">{obj.gone ? 'deleted' : obj.deleting ? 'Terminating' : ''}</span>
      </div>
      <div className="ot-name">{name}</div>
      {!obj.gone && (
        <div className="ot-meta">
          {obj.owner !== undefined && (
            <div className={obj.owner === null ? 'is-orphan' : undefined}>
              <span>owner</span>
              {obj.owner ?? 'none'}
            </div>
          )}
          {obj.deleting && (
            <div className="is-warn">
              <span>deletionTimestamp</span>set
            </div>
          )}
          <AnimatePresence initial={false}>
            {obj.finalizers.map((f) => (
              <motion.div key={f} className="ot-fin" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                <span>finalizer</span>
                {f}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </motion.div>
  )
}

/**
 * A Deployment, its ReplicaSet and pods, linked by ownerReferences. Delete the Deployment with each
 * propagationPolicy, optionally with a finalizer of your own. Lessons use it as <OwnerTree />.
 */
export function OwnerTree() {
  const [policy, setPolicy] = useState<Policy>('Background')
  const [custom, setCustom] = useState(false)
  const [frame, setFrame] = useState(-1)
  const timer = useRef<number>(0)
  const frames = plan(policy, custom)
  const current = frame >= 0 ? frames[frame] : null
  const world = current?.world ?? initial(custom)
  const done = frame === frames.length - 1
  const waiting = !!current?.wait

  useEffect(() => {
    if (frame < 0 || done || waiting) return
    timer.current = window.setTimeout(() => setFrame((f) => f + 1), STEP_MS)
    return () => window.clearTimeout(timer.current)
  }, [frame, done, waiting])

  const reset = () => setFrame(-1)
  const log = frames.slice(0, frame + 1).reverse()

  return (
    <div className="dg ax ot">
      <div className="dg-controls">
        <label className="dg-field">
          <span>propagationPolicy</span>
          <span className="dg-segment" role="radiogroup" aria-label="propagationPolicy">
            {(['Background', 'Foreground', 'Orphan'] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={p === policy}
                className={p === policy ? 'is-on' : undefined}
                onClick={() => {
                  setPolicy(p)
                  reset()
                }}
              >
                {p}
              </button>
            ))}
          </span>
        </label>
        <label className="dg-field dg-check">
          <input
            type="checkbox"
            checked={custom}
            onChange={(e) => {
              setCustom(e.target.checked)
              reset()
            }}
          />
          <span>
            Add finalizer <code>{CLEANUP}</code>
          </span>
        </label>
      </div>

      <div className="ot-tree">
        <Card kind="Deployment" name="web" obj={world.deploy} />
        <div className={`ot-link${world.rs.owner === null || world.deploy.gone ? ' is-broken' : ''}`}>
          <span>ownerReference</span>
        </div>
        <Card kind="ReplicaSet" name="web-7f9c" obj={world.rs} />
        <div className={`ot-link is-fan${world.rs.gone ? ' is-broken' : ''}`}>
          <span>ownerReferences</span>
        </div>
        <div className="ot-pods">
          {world.pods.map((p, i) => (
            <Card key={POD_NAMES[i]} kind="Pod" name={POD_NAMES[i]} obj={p} small />
          ))}
        </div>
      </div>

      <div className="dg-actions">
        {waiting ? (
          <button type="button" onClick={() => setFrame((f) => f + 1)}>
            Remove {CLEANUP}
          </button>
        ) : (
          <button type="button" className="is-bad" disabled={frame >= 0} onClick={() => setFrame(0)}>
            kubectl delete deployment web <small>--cascade={policy === 'Background' ? 'background' : policy === 'Foreground' ? 'foreground' : 'orphan'}</small>
          </button>
        )}
        <button type="button" className="is-quiet" onClick={reset} disabled={frame < 0}>
          Start over
        </button>
      </div>

      <ol className="dg-events ot-log" aria-live="polite">
        {log.length === 0 && <li className="ot-hint">Pick a policy, then delete the Deployment.</li>}
        {log.map((f) => (
          <motion.li key={f.log} className={f.tone ? `is-${f.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
            {f.log}
          </motion.li>
        ))}
      </ol>
    </div>
  )
}
