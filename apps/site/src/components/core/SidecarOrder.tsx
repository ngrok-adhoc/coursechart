import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Segment } from '../workloads/ui'

type Style = 'containers' | 'sidecar'
type Workload = 'Deployment' | 'Job'
type State = 'none' | 'waiting' | 'running' | 'stopping' | 'done'

interface Box {
  state: State
  note: string
}

interface Snapshot {
  shipper: Box
  app: Box
  status: string
  ready: string
  lines: { id: number; text: string; lost: boolean }[]
  event?: { text: string; tone?: 'good' | 'warn' | 'bad' }
}

const idle: Snapshot = { shipper: { state: 'none', note: '' }, app: { state: 'none', note: '' }, status: '', ready: '', lines: [] }

/**
 * The whole run for one setting, as a list of snapshots played one after another. Each snapshot only lists what changed
 * from the previous one, so the script reads like the kubelet's log.
 */
function script(style: Style, workload: Workload): Partial<Snapshot>[] {
  const native = style === 'sidecar'
  const line = (id: number, text: string, lost = false) => ({ id, text, lost })
  const start: Partial<Snapshot>[] = native
    ? [
        { shipper: { state: 'running', note: 'init container, restartPolicy: Always' }, app: { state: 'waiting', note: 'waits for the sidecar to start' }, status: 'PodInitializing', ready: '1/2', event: { text: 'kubelet: started sidecar log-shipper first' } },
        { app: { state: 'running', note: 'regular container' }, status: 'Running', ready: '2/2', event: { text: 'kubelet: log-shipper has started, starting app', tone: 'good' } },
        { lines: [line(1, 'app: listening on :8080'), line(2, 'app: connected to postgres')] },
        { lines: [line(1, 'app: listening on :8080'), line(2, 'app: connected to postgres'), line(3, 'app: GET /orders 200')] },
      ]
    : [
        { shipper: { state: 'waiting', note: 'pulling fluent-bit, starting' }, app: { state: 'running', note: 'started at the same time' }, status: 'Running', ready: '1/2', event: { text: 'kubelet: started app and log-shipper together, in no set order', tone: 'warn' } },
        { lines: [line(1, 'app: listening on :8080', true), line(2, 'app: connected to postgres', true)], event: { text: 'app wrote two lines before the shipper was up', tone: 'warn' } },
        { shipper: { state: 'running', note: 'regular container' }, ready: '2/2' },
        { lines: [line(1, 'app: listening on :8080', true), line(2, 'app: connected to postgres', true), line(3, 'app: GET /orders 200')] },
      ]

  const lines3 = [line(1, 'app: listening on :8080', !native), line(2, 'app: connected to postgres', !native), line(3, 'app: GET /orders 200')]
  let end: Partial<Snapshot>[]
  if (workload === 'Job') {
    end = native
      ? [
          { app: { state: 'done', note: 'exit 0' }, ready: '1/2', lines: [...lines3, line(4, 'app: report written, exiting')], event: { text: 'app exited 0: the main container is done' } },
          { shipper: { state: 'stopping', note: 'SIGTERM: flushing' }, event: { text: 'kubelet: every main container finished, stopping sidecars' } },
          { shipper: { state: 'done', note: 'exit 143 is ignored' }, ready: '0/2', status: 'Completed', event: { text: 'pod Succeeded, Job complete', tone: 'good' } },
        ]
      : [
          { app: { state: 'done', note: 'exit 0' }, ready: '1/2', lines: [...lines3, line(4, 'app: report written, exiting')], event: { text: 'app exited 0' } },
          { status: 'NotReady', event: { text: 'log-shipper is still running, so the pod is still Running', tone: 'warn' } },
          { event: { text: 'the Job waits for the pod to finish. It never does.', tone: 'bad' } },
        ]
  } else {
    end = native
      ? [
          { app: { state: 'stopping', note: 'SIGTERM: draining' }, shipper: { state: 'running', note: 'still shipping' }, status: 'Terminating', event: { text: 'kubectl delete pod: SIGTERM to app only' } },
          { app: { state: 'done', note: 'exit 0' }, ready: '1/2', lines: [...lines3, line(4, 'app: drained 3 requests, bye')], event: { text: 'app exited, its last line was shipped' } },
          { shipper: { state: 'stopping', note: 'SIGTERM: flushing' } },
          { shipper: { state: 'done', note: 'exit 0' }, ready: '0/2', event: { text: 'kubelet stopped sidecars after the app, in reverse order', tone: 'good' } },
        ]
      : [
          { app: { state: 'stopping', note: 'SIGTERM: draining' }, shipper: { state: 'stopping', note: 'SIGTERM at the same time' }, status: 'Terminating', event: { text: 'kubectl delete pod: SIGTERM to both containers at once', tone: 'warn' } },
          { shipper: { state: 'done', note: 'exit 0' }, ready: '1/2' },
          { app: { state: 'done', note: 'exit 0' }, ready: '0/2', lines: [...lines3, line(4, 'app: drained 3 requests, bye', true)], event: { text: "the shipper stopped first, so the app's last line was lost", tone: 'bad' } },
        ]
  }
  return [...start, ...end]
}

const STEP_MS = 900
const START_STEPS = 4

/**
 * A pod with an app and a log shipper, declared as two regular containers or as a native sidecar. Start it, then let
 * the Job finish or delete the pod, and watch the start order, the shutdown order and which log lines get shipped.
 */
export function SidecarOrder() {
  const [style, setStyle] = useState<Style>('sidecar')
  const [workload, setWorkload] = useState<Workload>('Deployment')
  const [step, setStep] = useState(0)
  const [target, setTarget] = useState(0)
  const [events, setEvents] = useState<{ id: number; text: string; tone?: string }[]>([])
  const nextId = useRef(0)

  const steps = script(style, workload)
  const snap = steps.slice(0, step).reduce<Snapshot>((s, p) => ({ ...s, ...p }), idle)

  useEffect(() => {
    if (step >= target) return
    const id = window.setTimeout(() => {
      const e = steps[step].event
      if (e) setEvents((list) => [{ id: nextId.current++, ...e }, ...list].slice(0, 5))
      setStep(step + 1)
    }, step === 0 ? 150 : STEP_MS)
    return () => window.clearTimeout(id)
  })

  const reset = () => {
    setStep(0)
    setTarget(0)
    setEvents([])
  }
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    reset()
  }

  const busy = step < target
  const started = step >= START_STEPS
  const finished = step >= steps.length

  const card = (name: string, kind: string, b: Box) => (
    <motion.div layout className={`cx-ctr is-${b.state}`}>
      <div className="cx-ctr-head">
        <span className="cx-mono">{name}</span>
        <span className="cx-kind">{kind}</span>
      </div>
      <span className="cx-state">{b.state === 'none' ? 'not created' : b.state === 'waiting' ? 'Waiting' : b.state === 'running' ? 'Running' : b.state === 'stopping' ? 'Terminating' : 'Terminated'}</span>
      <span className="cx-note">{b.note || ' '}</span>
    </motion.div>
  )

  return (
    <div className="dg cx">
      <div className="dg-controls">
        <Segment label="log-shipper is" value={style} options={['containers', 'sidecar'] as const} onChange={change(setStyle)} format={(v) => (v === 'sidecar' ? 'a native sidecar' : 'a second container')} />
        <Segment label="pod belongs to a" value={workload} options={['Deployment', 'Job'] as const} onChange={change(setWorkload)} />
      </div>

      <pre className="cx-yaml">
        {style === 'sidecar' ? (
          <>
            <span className="is-hot">initContainers:</span>
            {'\n- name: log-shipper\n  image: fluent/fluent-bit:3.1\n  '}
            <span className="is-hot">restartPolicy: Always</span>
            {'\ncontainers:\n- name: app\n  image: acme/report:2.4'}
          </>
        ) : (
          'containers:\n- name: app\n  image: acme/report:2.4\n- name: log-shipper\n  image: fluent/fluent-bit:3.1'
        )}
      </pre>

      <div className="cx-pod">
        <div className="cx-pod-head">
          <span className="cx-kind">pod</span>
          <span className="cx-mono">report-7d9f-x2k4q</span>
        </div>
        <div className="cx-ctrs">
          {card('log-shipper', style === 'sidecar' ? 'sidecar' : 'container', snap.shipper)}
          {card('app', 'container', snap.app)}
        </div>
        <div className="cx-shipped" aria-label="Log lines">
          <span className="cx-kind">lines the shipper sent on</span>
          <AnimatePresence initial={false}>
            {snap.lines.map((l) => (
              <motion.span key={l.id} className={l.lost ? 'is-lost' : 'is-ok'} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
                {l.lost ? '✕ ' : '✓ '}
                {l.text}
              </motion.span>
            ))}
          </AnimatePresence>
          {!snap.lines.length && <span className="cx-muted">Nothing yet.</span>}
        </div>
      </div>

      <div className={`wl-status${finished && workload === 'Job' && style === 'containers' ? ' is-bad' : finished ? ' is-good' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl get pod report-7d9f-x2k4q</span>
        <span>{snap.status ? `READY ${snap.ready}   STATUS ${snap.status}` : 'Error from server (NotFound): pods "report-7d9f-x2k4q" not found'}</span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={step > 0} onClick={() => setTarget(START_STEPS)}>
          Start the pod
        </button>
        <button type="button" className={workload === 'Deployment' ? 'is-bad' : undefined} disabled={!started || busy || finished} onClick={() => setTarget(steps.length)}>
          {workload === 'Job' ? 'Let the app finish' : 'Delete the pod'} <small>{workload === 'Job' ? 'exit 0' : 'kubectl delete pod'}</small>
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>

      <ol className="dg-events wl-events cx-events" aria-live="polite">
        {events.map((e) => (
          <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
            <span>{e.text}</span>
          </motion.li>
        ))}
        {!events.length && <li className="cx-muted">Start the pod to watch the kubelet order the containers.</li>}
      </ol>
    </div>
  )
}
