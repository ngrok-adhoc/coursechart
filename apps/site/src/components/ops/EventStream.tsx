import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { Chips, Segment, age, useTimeout } from './ui'

type Kind = 'Normal' | 'Warning'

interface Emit {
  at: number
  /** Events with the same key are one event with a growing count, the way Kubernetes deduplicates them. */
  key: string
  type: Kind
  reason: string
  from: string
  object: string
  msg: string
}

interface PodState {
  at: number
  status: string
  ready: string
  restarts: number
  node: string
}

interface Script {
  pod: string
  emits: Emit[]
  states: PodState[]
}

type ScenarioId = 'crash' | 'pull' | 'pending' | 'rollout'

const SCENARIOS: Record<ScenarioId, { label: string; build: (horizon: number) => Script; read: string; later: string }> = {
  crash: {
    label: 'Crashing app',
    build: crash,
    read: 'The container starts, exits, and the kubelet waits longer before each restart. The same four events repeat, so their counts climb instead of the list growing.',
    later: 'An hour later only the events that keep happening are left. Scheduled, which said which node the pod went to, has expired. The pod itself still says CrashLoopBackOff.',
  },
  pull: {
    label: 'Bad image tag',
    build: pull,
    read: 'The kubelet can’t pull the image. Failed carries the registry’s answer, which is the line you want. ErrImagePull turns into ImagePullBackOff as the retries slow down.',
    later: 'An hour later the pull keeps failing, so its events stay fresh. Only Scheduled has aged out.',
  },
  pending: {
    label: 'Nothing fits',
    build: pending,
    read: 'No node has enough free CPU, so the pod stays Pending with no node. The only events come from the scheduler, and its message says why each node was rejected.',
    later: 'The scheduler keeps retrying, so FailedScheduling is still there an hour later, with a much higher count.',
  },
  rollout: {
    label: 'Healthy rollout',
    build: rollout,
    read: 'Three controllers report on three objects: the Deployment scales a ReplicaSet, the ReplicaSet creates a pod, the scheduler and kubelet start it. Try --for to see only the pod’s part.',
    later: 'An hour later every event is gone, because nothing new happened. The pod runs fine. Events are a short-lived log, not a record of how the pod got here.',
  },
}

const PLAY_HORIZON = 330
const STEP_MS = 520
const HOUR = 3600

type Filter = 'all' | 'for' | 'warn'

/**
 * Plays the events a few pod problems produce, the way `kubectl events` prints them: deduplicated with counts,
 * filterable with --for and --types, and expiring after an hour. Lessons use it as <EventStream />.
 */
export function EventStream() {
  const [scenario, setScenario] = useState<ScenarioId>('crash')
  const [filter, setFilter] = useState<Filter>('all')
  const [step, setStep] = useState(0)
  const [skipped, setSkipped] = useState(false)
  const [run, setRun] = useState(0)

  const sc = SCENARIOS[scenario]
  const script = useMemo(() => sc.build(PLAY_HORIZON), [sc])
  const later = useMemo(() => sc.build(PLAY_HORIZON + HOUR), [sc])
  const playing = !skipped && step < script.emits.length

  useTimeout(() => setStep((s) => s + 1), playing ? (step === 0 ? 300 : STEP_MS) : null, [step, run])

  const shown = skipped ? later.emits : script.emits.slice(0, step)
  const now = skipped ? PLAY_HORIZON + HOUR : (shown.at(-1)?.at ?? 0)
  const rows = useMemo(() => {
    const byKey = new Map<string, { e: Emit; first: number; last: number; count: number }>()
    for (const e of shown) {
      const r = byKey.get(e.key)
      if (r) {
        r.e = e
        r.last = e.at
        r.count++
      } else byKey.set(e.key, { e, first: e.at, last: e.at, count: 1 })
    }
    return [...byKey.values()].filter((r) => now - r.last < HOUR).sort((a, b) => a.last - b.last)
  }, [shown, now])

  const states = (skipped ? later : script).states
  const pod = states.filter((s) => s.at <= now).at(-1) ?? states[0]
  const podRef = `pod/${script.pod}`
  const visible = rows.filter((r) => (filter === 'for' ? r.e.object === podRef : filter === 'warn' ? r.e.type === 'Warning' : true))

  const restart = (id = scenario) => {
    setScenario(id)
    setStep(0)
    setSkipped(false)
    setRun((r) => r + 1)
  }

  const command = filter === 'for' ? `kubectl events --for ${podRef}` : filter === 'warn' ? 'kubectl events --types=Warning' : 'kubectl events'
  const bad = /BackOff|Err|Pending|Error/.test(pod.status)

  return (
    <div className="dg ops ops-events">
      <Chips label="Scenario" value={scenario} options={Object.keys(SCENARIOS) as ScenarioId[]} onChange={restart} format={(id) => SCENARIOS[id].label} />

      <div className="ops-pod">
        <div className="ops-pod-head">
          <span>NAME</span>
          <span>READY</span>
          <span>STATUS</span>
          <span>RESTARTS</span>
          <span>NODE</span>
        </div>
        <div className="ops-pod-row">
          <span>{script.pod}</span>
          <span>{pod.ready}</span>
          <motion.span key={pod.status} className={bad ? 'is-bad' : pod.status === 'Running' ? 'is-good' : undefined} initial={{ opacity: 0.2 }} animate={{ opacity: 1 }}>
            {pod.status}
          </motion.span>
          <span>{pod.restarts}</span>
          <span>{pod.node}</span>
        </div>
      </div>

      <div className="ops-term">
        <div className="ops-prompt">
          <span className="ops-dollar">$</span> {command}
        </div>
        <div className="ops-ev-table" role="table" aria-label="Events">
          <div className="ops-ev-row ops-ev-head" role="row">
            <span role="columnheader">LAST SEEN</span>
            <span role="columnheader">TYPE</span>
            <span role="columnheader">REASON</span>
            <span role="columnheader">OBJECT</span>
            <span role="columnheader">MESSAGE</span>
          </div>
          <AnimatePresence initial={false}>
            {visible.map((r) => (
              <motion.div
                key={`${run}-${r.e.key}`}
                layout="position"
                role="row"
                className={`ops-ev-row${r.e.type === 'Warning' ? ' is-warn' : ''}`}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10, transition: { duration: 0.35 } }}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              >
                <span role="cell" className="ops-ev-age">
                  {age(now - r.last)}
                  {r.count > 1 && ' '}
                  {r.count > 1 && (
                    <motion.em key={r.count} initial={{ scale: 1.5, color: '#ffffff' }} animate={{ scale: 1, color: 'var(--ops-count)' }}>
                      (x{r.count} over {age(now - r.first)})
                    </motion.em>
                  )}
                </span>
                <span role="cell" className="ops-ev-type">
                  {r.e.type}
                </span>
                <span role="cell" className="ops-ev-reason" title={`from ${r.e.from}`}>
                  {r.e.reason}
                </span>
                <span role="cell" className="ops-ev-object">
                  {r.e.object}
                </span>
                <span role="cell" className="ops-ev-msg">
                  {r.e.msg}
                </span>
              </motion.div>
            ))}
          </AnimatePresence>
          {!visible.length && <div className="ops-ev-empty">{step === 0 && !skipped ? 'Waiting for the first event…' : 'No resources found in default namespace.'}</div>}
        </div>
      </div>

      <div className="ops-stats">
        <span className="ops-clock">{skipped ? '1 hour later' : `t + ${age(now)}`}</span>
        <span>
          <b>{shown.length}</b> occurrences
        </span>
        <span>
          <b>{rows.length}</b> Event objects stored
        </span>
        {skipped && (
          <span>
            <b>{new Set(shown.map((e) => e.key)).size - rows.length}</b> expired
          </span>
        )}
      </div>

      <p className="dg-note">{skipped ? sc.later : sc.read}</p>

      <div className="dg-controls">
        <Segment label="FILTER" value={filter} options={['all', 'for', 'warn'] as const} onChange={setFilter} format={(f) => (f === 'all' ? 'namespace' : f === 'for' ? '--for pod' : '--types=Warning')} />
        <div className="ops-buttons">
          <button type="button" className="ops-btn" disabled={skipped || playing} onClick={() => setSkipped(true)}>
            Skip ahead 1 hour
          </button>
          <button type="button" className="ops-btn is-quiet" onClick={() => restart()}>
            Replay
          </button>
        </div>
      </div>
    </div>
  )
}

const NODE = 'node-b'
const IMAGE = 'ghcr.io/acme/web:2.4'

function crash(horizon: number): Script {
  const pod = 'web-7d9f-x2k4q'
  const o = `pod/${pod}`
  const k = (at: number, key: string, type: Kind, reason: string, msg: string, from = 'kubelet'): Emit => ({ at, key, type, reason, from, object: o, msg })
  const emits: Emit[] = [
    k(0, 'sched', 'Normal', 'Scheduled', `Successfully assigned default/${pod} to ${NODE}`, 'default-scheduler'),
    k(1, 'pulling', 'Normal', 'Pulling', `Pulling image "${IMAGE}"`),
    k(4, 'pulled', 'Normal', 'Pulled', `Successfully pulled image "${IMAGE}" in 2.9s`),
    k(4, 'created', 'Normal', 'Created', 'Created container: web'),
    k(5, 'started', 'Normal', 'Started', 'Started container web'),
  ]
  const states: PodState[] = [
    { at: 0, status: 'ContainerCreating', ready: '0/1', restarts: 0, node: NODE },
    { at: 5, status: 'Running', ready: '1/1', restarts: 0, node: NODE },
  ]
  let crashAt = 6
  let delay = 10
  let restarts = 0
  while (crashAt < horizon) {
    restarts++
    states.push({ at: crashAt, status: 'Error', ready: '0/1', restarts: restarts - 1, node: NODE })
    states.push({ at: crashAt + 1, status: 'CrashLoopBackOff', ready: '0/1', restarts, node: NODE })
    emits.push(k(crashAt + 1, 'backoff', 'Warning', 'BackOff', `Back-off restarting failed container web in pod ${pod}`))
    const again = crashAt + 1 + delay
    if (again >= horizon) break
    emits.push(k(again, 'present', 'Normal', 'Pulled', `Container image "${IMAGE}" already present on machine`))
    emits.push(k(again, 'created', 'Normal', 'Created', 'Created container: web'))
    emits.push(k(again + 1, 'started', 'Normal', 'Started', 'Started container web'))
    states.push({ at: again + 1, status: 'Running', ready: '1/1', restarts, node: NODE })
    crashAt = again + 2
    delay = Math.min(delay * 2, 300)
  }
  return { pod, emits, states }
}

function pull(horizon: number): Script {
  const pod = 'web-5c8b-p8dzm'
  const o = `pod/${pod}`
  const img = 'ghcr.io/acme/web:2.50'
  const k = (at: number, key: string, type: Kind, reason: string, msg: string, from = 'kubelet'): Emit => ({ at, key, type, reason, from, object: o, msg })
  const emits: Emit[] = [k(0, 'sched', 'Normal', 'Scheduled', `Successfully assigned default/${pod} to ${NODE}`, 'default-scheduler')]
  const states: PodState[] = [{ at: 0, status: 'ContainerCreating', ready: '0/1', restarts: 0, node: NODE }]
  let t = 1
  let delay = 10
  while (t < horizon) {
    emits.push(k(t, 'pulling', 'Normal', 'Pulling', `Pulling image "${img}"`))
    emits.push(k(t + 1, 'failed', 'Warning', 'Failed', `Failed to pull image "${img}": ${img}: not found`))
    emits.push(k(t + 1, 'errpull', 'Warning', 'Failed', 'Error: ErrImagePull'))
    states.push({ at: t + 1, status: 'ErrImagePull', ready: '0/1', restarts: 0, node: NODE })
    emits.push(k(t + 2, 'backoff', 'Normal', 'BackOff', `Back-off pulling image "${img}"`))
    emits.push(k(t + 2, 'pullbackoff', 'Warning', 'Failed', 'Error: ImagePullBackOff'))
    states.push({ at: t + 2, status: 'ImagePullBackOff', ready: '0/1', restarts: 0, node: NODE })
    t += 2 + delay
    delay = Math.min(delay * 2, 300)
  }
  return { pod, emits, states }
}

function pending(horizon: number): Script {
  const pod = 'web-9f2c-qz7lm'
  const emits: Emit[] = []
  for (const at of [0, 14, 45, 110, 230]) emits.push(fs(pod, at))
  for (let at = 530; at < horizon; at += 300) emits.push(fs(pod, at))
  return { pod, emits: emits.filter((e) => e.at < horizon), states: [{ at: 0, status: 'Pending', ready: '0/1', restarts: 0, node: '<none>' }] }
}

function fs(pod: string, at: number): Emit {
  return {
    at,
    key: 'fs',
    type: 'Warning',
    reason: 'FailedScheduling',
    from: 'default-scheduler',
    object: `pod/${pod}`,
    msg: '0/3 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 2 Insufficient cpu. preemption: 0/3 nodes are available: 1 Preemption is not helpful for scheduling, 2 No preemption victims found for incoming pod.',
  }
}

function rollout(): Script {
  const rs = 'web-6b7f9c'
  const pod = `${rs}-h4vns`
  const o = `pod/${pod}`
  return {
    pod,
    emits: [
      { at: 0, key: 'scale', type: 'Normal', reason: 'ScalingReplicaSet', from: 'deployment-controller', object: 'deployment/web', msg: `Scaled up replica set ${rs} from 0 to 1` },
      { at: 0, key: 'create', type: 'Normal', reason: 'SuccessfulCreate', from: 'replicaset-controller', object: `replicaset/${rs}`, msg: `Created pod: ${pod}` },
      { at: 0, key: 'sched', type: 'Normal', reason: 'Scheduled', from: 'default-scheduler', object: o, msg: `Successfully assigned default/${pod} to ${NODE}` },
      { at: 1, key: 'pulling', type: 'Normal', reason: 'Pulling', from: 'kubelet', object: o, msg: `Pulling image "${IMAGE}"` },
      { at: 3, key: 'pulled', type: 'Normal', reason: 'Pulled', from: 'kubelet', object: o, msg: `Successfully pulled image "${IMAGE}" in 2.1s` },
      { at: 3, key: 'created', type: 'Normal', reason: 'Created', from: 'kubelet', object: o, msg: 'Created container: web' },
      { at: 4, key: 'started', type: 'Normal', reason: 'Started', from: 'kubelet', object: o, msg: 'Started container web' },
    ],
    states: [
      { at: 0, status: 'Pending', ready: '0/1', restarts: 0, node: '<none>' },
      { at: 0.5, status: 'ContainerCreating', ready: '0/1', restarts: 0, node: NODE },
      { at: 4, status: 'Running', ready: '1/1', restarts: 0, node: NODE },
    ],
  }
}
