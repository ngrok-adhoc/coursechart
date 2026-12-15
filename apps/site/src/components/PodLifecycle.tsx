import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type Policy = 'Always' | 'OnFailure' | 'Never'
type Phase = 'Pending' | 'Running' | 'Succeeded' | 'Failed' | 'Unknown'
type NodeName = 'node-a' | 'node-b'

interface Pod {
  name: string
  uid: string
  ip: string
  node: NodeName
  phase: Phase
  /** What `kubectl get pods` shows in its STATUS column. */
  status: string
  restarts: number
  /** Each back-off the kubelet waited before a restart, in seconds. */
  backoffs: number[]
}

interface Event {
  id: number
  at: number
  text: string
  tone?: 'warn' | 'bad' | 'good'
}

// Successive pods a controller could create. Each replacement is a new pod: new name, UID and IP.
const identities = [
  { name: 'web-7f9c-x2k4q', uid: '3f1c…a9', ip: '10.244.1.7' },
  { name: 'web-7f9c-p8dzm', uid: '91be…04', ip: '10.244.2.13' },
  { name: 'web-7f9c-lq6tw', uid: 'c27a…5e', ip: '10.244.1.22' },
  { name: 'web-7f9c-9hvrn', uid: '5d40…b7', ip: '10.244.2.31' },
]

const PHASES: Phase[] = ['Pending', 'Running', 'Succeeded', 'Failed']
const STEP_MS = 900
const MAX_BACKOFF = 300

/**
 * A playable pod: crash its container under each restartPolicy to see restarts and CrashLoopBackOff,
 * or fail its node to see the pod replaced rather than moved. Lessons use it as <PodLifecycle />.
 */
export function PodLifecycle() {
  const [policy, setPolicy] = useState<Policy>('Always')
  const [managed, setManaged] = useState(true)
  const [pod, setPod] = useState<Pod | null>(null)
  const [down, setDown] = useState<NodeName | null>(null)
  const [events, setEvents] = useState<Event[]>([])
  const [busy, setBusy] = useState(false)
  const clock = useRef(0)
  const generation = useRef(0)
  const nextId = useRef(0)
  const timers = useRef<number[]>([])

  const later = (fn: () => void, ms = STEP_MS) => timers.current.push(window.setTimeout(fn, ms))
  const log = (text: string, tone?: Event['tone'], advance = 0) => {
    clock.current += advance
    const at = clock.current
    setEvents((list) => [{ id: nextId.current++, at, text, tone }, ...list].slice(0, 6))
  }

  const create = (index: number, node: NodeName) => {
    const id = identities[index % identities.length]
    setPod({ ...id, node, phase: 'Pending', status: 'ContainerCreating', restarts: 0, backoffs: [] })
    log(`Scheduled ${id.name} to ${node}`)
    setBusy(true)
    later(() => {
      setPod((p) => p && { ...p, phase: 'Running', status: 'Running' })
      log('Started container web', 'good', 3)
      setBusy(false)
    })
  }

  const reset = (nextPolicy = policy, nextManaged = managed) => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    clock.current = 0
    generation.current = 0
    setPolicy(nextPolicy)
    setManaged(nextManaged)
    setDown(null)
    setEvents([])
    create(0, 'node-a')
  }

  useEffect(() => {
    reset()
    return () => timers.current.forEach(clearTimeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const exit = (code: number) => {
    if (!pod || pod.phase !== 'Running' || busy) return
    const restart = policy === 'Always' || (policy === 'OnFailure' && code !== 0)
    log(`Container web exited with code ${code}`, code === 0 ? undefined : 'bad')
    if (!restart) {
      const phase = code === 0 ? 'Succeeded' : 'Failed'
      setPod({ ...pod, phase, status: code === 0 ? 'Completed' : 'Error' })
      log(`restartPolicy ${policy}: no restart. Pod is ${phase}.`, code === 0 ? 'good' : 'bad')
      return
    }
    const delay = Math.min(10 * 2 ** pod.restarts, MAX_BACKOFF)
    const looping = pod.restarts >= 1
    setPod({ ...pod, status: looping ? 'CrashLoopBackOff' : code === 0 ? 'Completed' : 'Error', backoffs: [...pod.backoffs, delay].slice(-8) })
    log(`Back-off ${delay}s restarting container web`, 'warn')
    setBusy(true)
    later(() => {
      setPod((p) => p && { ...p, status: 'Running', restarts: p.restarts + 1 })
      log('Restarted container web in the same pod', undefined, delay)
      setBusy(false)
    })
  }

  const failNode = () => {
    if (!pod || down) return
    const lost = pod.node
    const other: NodeName = lost === 'node-a' ? 'node-b' : 'node-a'
    timers.current.forEach(clearTimeout)
    timers.current = []
    setDown(lost)
    setBusy(true)
    setPod({ ...pod, phase: 'Unknown', status: 'Unknown' })
    log(`${lost} stopped responding`, 'bad')
    later(() => {
      setPod(null)
      log(`${pod.name} marked for deletion`, 'bad', 300)
      later(() => {
        if (managed) {
          log(`Controller saw too few pods and created a replacement`, 'good')
          generation.current += 1
          create(generation.current, other)
        } else {
          log('Nothing recreates a bare pod. It is gone.', 'bad')
          setBusy(false)
        }
      })
    })
  }

  const terminal = pod?.phase === 'Succeeded' || pod?.phase === 'Failed'
  const canAct = !!pod && pod.phase === 'Running' && !busy

  return (
    <div className="dg">
      <div className="dg-controls">
        <label className="dg-field">
          <span>restartPolicy</span>
          <span className="dg-segment" role="radiogroup" aria-label="restartPolicy">
            {(['Always', 'OnFailure', 'Never'] as const).map((p) => (
              <button key={p} type="button" role="radio" aria-checked={p === policy} className={p === policy ? 'is-on' : undefined} onClick={() => p !== policy && reset(p)}>
                {p}
              </button>
            ))}
          </span>
        </label>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={managed} onChange={(e) => reset(policy, e.target.checked)} />
          <span>Managed by a controller</span>
        </label>
      </div>

      <div className="dg-phases" aria-label={`Phase: ${pod?.phase ?? 'none'}`}>
        {PHASES.map((p) => (
          <span key={p} className={`dg-phase${pod?.phase === p ? ' is-on' : ''}${p === 'Failed' ? ' is-bad' : ''}`}>
            {p}
          </span>
        ))}
      </div>

      <div className="dg-nodes">
        {(['node-a', 'node-b'] as const).map((node) => (
          <div key={node} className={`dg-node${down === node ? ' is-down' : ''}`}>
            <div className="dg-node-head">
              <span>{node}</span>
              <span>{down === node ? 'NotReady' : 'Ready'}</span>
            </div>
            <AnimatePresence mode="popLayout">
              {pod?.node === node && (
                <motion.div
                  key={pod.name}
                  className={`dg-pod is-${pod.phase.toLowerCase()}${pod.status === 'CrashLoopBackOff' ? ' is-looping' : ''}`}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7, filter: 'grayscale(1)' }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                >
                  <div className="dg-pod-name">{pod.name}</div>
                  <dl>
                    <dt>IP</dt>
                    <dd>{pod.ip}</dd>
                    <dt>UID</dt>
                    <dd>{pod.uid}</dd>
                    <dt>STATUS</dt>
                    <dd className="dg-status">{pod.status}</dd>
                    <dt>RESTARTS</dt>
                    <dd>{pod.restarts}</dd>
                  </dl>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>

      <div className="dg-actions">
        <button type="button" disabled={!canAct} onClick={() => exit(1)}>
          Crash the container <small>exit 1</small>
        </button>
        <button type="button" disabled={!canAct} onClick={() => exit(0)}>
          Finish the work <small>exit 0</small>
        </button>
        <button type="button" className="is-bad" disabled={!pod || !!down || busy} onClick={failNode}>
          Fail {pod?.node ?? 'the node'}
        </button>
        <button type="button" className="is-quiet" onClick={() => reset()}>
          {terminal || !pod ? 'Start over' : 'Reset'}
        </button>
      </div>

      <div className="dg-bottom">
        <div className="dg-backoff" aria-label="Restart back-off delays">
          <div className="dg-caption">Back-off before each restart</div>
          <div className="dg-bars">
            {(pod?.backoffs ?? []).map((s, i) => (
              <motion.div key={i} className="dg-bar" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} style={{ height: `${Math.sqrt(s / MAX_BACKOFF) * 100}%` }}>
                <span>{s}s</span>
              </motion.div>
            ))}
            {!pod?.backoffs.length && <div className="dg-empty">Crash the container to see the delays grow.</div>}
          </div>
        </div>
        <ol className="dg-events" aria-live="polite">
          {events.map((e) => (
            <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              <time>+{e.at}s</time>
              {e.text}
            </motion.li>
          ))}
        </ol>
      </div>
    </div>
  )
}
