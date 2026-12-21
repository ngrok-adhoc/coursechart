import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Status = 'True' | 'False' | 'Unknown'
interface Cond {
  type: string
  status: Status
  reason: string
  message: string
  at: string
}
interface Step {
  conditions: Cond[]
  /** metadata.generation and status.observedGeneration, for kinds that report them. */
  gen?: [number, number]
  phase?: string
  cli: string
  cliTone?: 'good' | 'bad'
  text: string
}
interface Scenario {
  id: string
  label: string
  object: string
  cmd: string
  steps: Step[]
}

/** Conditions whose healthy value is False. Everything else is healthy when True. */
const NORMAL_FALSE = new Set(['ReplicaFailure'])

const settled: Cond[] = [
  { type: 'Available', status: 'True', reason: 'MinimumReplicasAvailable', message: 'Deployment has minimum availability.', at: '09:14:09' },
  { type: 'Progressing', status: 'True', reason: 'NewReplicaSetAvailable', message: 'ReplicaSet "web-6d4f" has successfully progressed.', at: '09:14:02' },
]
const progressing = (reason: string, message: string): Cond => ({ type: 'Progressing', status: 'True', reason, message, at: '09:14:02' })
const settledStep: Step = {
  conditions: settled,
  gen: [1, 1],
  cli: 'deployment "web" successfully rolled out',
  cliTone: 'good',
  text: 'A settled Deployment. Available=True: enough pods are serving. Progressing=True with reason NewReplicaSetAvailable: the last rollout finished.',
}
const edited = (what: string): Step => ({
  conditions: settled,
  gen: [2, 1],
  cli: 'Waiting for deployment spec update to be observed...',
  text: `You ${what}. generation is now 2, but observedGeneration is still 1, so every condition below still describes the old spec. Don't trust them yet.`,
})
const observed = (rs: string): Step => ({
  conditions: [settled[0], progressing('NewReplicaSetCreated', `Created new replica set "${rs}"`)],
  gen: [2, 2],
  cli: 'Waiting for deployment "web" rollout to finish: 0 out of 3 new replicas have been updated...',
  text: 'The controller caught up and started a rollout. The reason changed but lastTransitionTime did not: it only moves when status flips between True, False and Unknown.',
})

const scenarios: Scenario[] = [
  {
    id: 'rollout',
    label: 'Rollout',
    object: 'deployment/web',
    cmd: 'kubectl rollout status deployment/web',
    steps: [
      settledStep,
      edited('changed the image to nginx:1.28'),
      observed('web-8b1c'),
      {
        conditions: [settled[0], progressing('ReplicaSetUpdated', 'ReplicaSet "web-8b1c" is progressing.')],
        gen: [2, 2],
        cli: 'Waiting for deployment "web" rollout to finish: 2 of 3 updated replicas are available...',
        text: 'New pods come up while old ones go. Available stays True the whole time, because the rollout never drops below the minimum.',
      },
      {
        conditions: [settled[0], progressing('NewReplicaSetAvailable', 'ReplicaSet "web-8b1c" has successfully progressed.')],
        gen: [2, 2],
        cli: 'deployment "web" successfully rolled out',
        cliTone: 'good',
        text: 'Done. Same two conditions as before, now describing generation 2. kubectl rollout status exits 0.',
      },
    ],
  },
  {
    id: 'stuck',
    label: 'Bad image',
    object: 'deployment/web',
    cmd: 'kubectl rollout status deployment/web',
    steps: [
      settledStep,
      edited('set the image to nginx:1.281, a tag that does not exist'),
      observed('web-9c2e'),
      {
        conditions: [settled[0], progressing('ReplicaSetUpdated', 'ReplicaSet "web-9c2e" is progressing.')],
        gen: [2, 2],
        cli: 'Waiting for deployment "web" rollout to finish: 1 out of 3 new replicas have been updated...',
        text: 'The first new pod is stuck in ImagePullBackOff. Available is still True: the old pods keep serving, so users notice nothing yet.',
      },
      {
        conditions: [settled[0], { type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded', message: 'ReplicaSet "web-9c2e" has timed out progressing.', at: '09:30:05' }],
        gen: [2, 2],
        cli: 'error: deployment "web" exceeded its progress deadline',
        cliTone: 'bad',
        text: 'No progress for progressDeadlineSeconds (600 by default), so Progressing flips to False and lastTransitionTime moves. Kubernetes only reports this. It does not roll back for you.',
      },
    ],
  },
  {
    id: 'quota',
    label: 'Over quota',
    object: 'deployment/web',
    cmd: 'kubectl rollout status deployment/web',
    steps: [
      settledStep,
      edited('scaled to 5 replicas in a namespace whose quota allows 4 pods'),
      {
        conditions: [
          settled[0],
          progressing('ReplicaSetUpdated', 'ReplicaSet "web-6d4f" is progressing.'),
          {
            type: 'ReplicaFailure',
            status: 'True',
            reason: 'FailedCreate',
            message: 'Error creating: pods "web-6d4f-" is forbidden: exceeded quota: object-counts, requested: pods=1, used: pods=4, limited: pods=4',
            at: '09:20:02',
          },
        ],
        gen: [2, 2],
        cli: 'Waiting for deployment "web" rollout to finish: 4 out of 5 new replicas have been updated...',
        text: 'A third condition appears. ReplicaFailure is a normal-false condition: True here is the bad news. The message names the quota that blocked the fifth pod.',
      },
      {
        conditions: [
          settled[0],
          { type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded', message: 'ReplicaSet "web-6d4f" has timed out progressing.', at: '09:30:02' },
          {
            type: 'ReplicaFailure',
            status: 'True',
            reason: 'FailedCreate',
            message: 'Error creating: pods "web-6d4f-" is forbidden: exceeded quota: object-counts, requested: pods=1, used: pods=4, limited: pods=4',
            at: '09:20:02',
          },
        ],
        gen: [2, 2],
        cli: 'error: deployment "web" exceeded its progress deadline',
        cliTone: 'bad',
        text: 'Ten minutes on, Progressing gives up too. Raise the quota or scale back, and the controller clears both on its next pass.',
      },
    ],
  },
  {
    id: 'pod',
    label: 'Pod',
    object: 'pod/web-x2k4q',
    cmd: 'kubectl get pod web-x2k4q',
    steps: [
      {
        conditions: [],
        phase: 'Pending',
        cli: 'web-x2k4q   0/1   Pending   0   0s',
        text: 'The pod object exists, but nothing has looked at it yet, so it has no conditions. A missing condition means the same as Unknown.',
      },
      {
        conditions: [{ type: 'PodScheduled', status: 'True', reason: '', message: '', at: '09:14:03' }],
        phase: 'Pending',
        cli: 'web-x2k4q   0/1   Pending   0   1s',
        text: 'The scheduler bound it to a node. PodScheduled=True.',
      },
      {
        conditions: [
          { type: 'PodScheduled', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'Initialized', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'PodReadyToStartContainers', status: 'True', reason: '', message: '', at: '09:14:05' },
          { type: 'ContainersReady', status: 'False', reason: 'ContainersNotReady', message: 'containers with unready status: [web]', at: '09:14:03' },
          { type: 'Ready', status: 'False', reason: 'ContainersNotReady', message: 'containers with unready status: [web]', at: '09:14:03' },
        ],
        phase: 'Pending',
        cli: 'web-x2k4q   0/1   ContainerCreating   0   3s',
        text: 'The kubelet takes over. No init containers, so Initialized is True at once. The sandbox and network are up. The containers are not ready yet, and the kubelet says so.',
      },
      {
        conditions: [
          { type: 'PodScheduled', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'Initialized', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'PodReadyToStartContainers', status: 'True', reason: '', message: '', at: '09:14:05' },
          { type: 'ContainersReady', status: 'True', reason: '', message: '', at: '09:14:12' },
          { type: 'Ready', status: 'True', reason: '', message: '', at: '09:14:12' },
        ],
        phase: 'Running',
        cli: 'web-x2k4q   1/1   Running   0   10s',
        text: 'The readiness probe passed. Ready=True, so Services start sending this pod traffic.',
      },
      {
        conditions: [
          { type: 'PodScheduled', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'Initialized', status: 'True', reason: '', message: '', at: '09:14:03' },
          { type: 'PodReadyToStartContainers', status: 'True', reason: '', message: '', at: '09:14:05' },
          { type: 'ContainersReady', status: 'False', reason: 'ContainersNotReady', message: 'containers with unready status: [web]', at: '10:02:40' },
          { type: 'Ready', status: 'False', reason: 'ContainersNotReady', message: 'containers with unready status: [web]', at: '10:02:40' },
        ],
        phase: 'Running',
        cli: 'web-x2k4q   0/1   Running   0   48m',
        cliTone: 'bad',
        text: 'Later the readiness probe starts failing. The phase still says Running. Only Ready=False tells you this pod was taken out of its Services.',
      },
    ],
  },
]

function healthy(c: Cond) {
  if (c.status === 'Unknown') return 'unknown'
  return (c.status === 'True') !== NORMAL_FALSE.has(c.type) ? 'good' : 'bad'
}

/**
 * Status conditions over time. Step through a rollout, a stuck rollout, a quota failure and a pod
 * starting up, and watch type, status, reason and lastTransitionTime change. Lessons use it as <ConditionsTimeline />.
 */
export function ConditionsTimeline() {
  const [id, setId] = useState('rollout')
  const [i, setI] = useState(0)
  const [playing, setPlaying] = useState(false)
  const scenario = scenarios.find((s) => s.id === id)!
  const step = scenario.steps[i]
  const last = i === scenario.steps.length - 1
  const stale = step.gen && step.gen[0] !== step.gen[1]

  useEffect(() => {
    if (!playing) return
    if (last) {
      setPlaying(false)
      return
    }
    const t = window.setTimeout(() => setI((n) => n + 1), 2600)
    return () => window.clearTimeout(t)
  }, [playing, last, i])

  return (
    <div className="dg ax ct">
      <div className="dg-tabs ct-tabs" role="tablist" aria-label="Scenario">
        {scenarios.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={s.id === id}
            className={s.id === id ? 'is-on' : undefined}
            onClick={() => {
              setId(s.id)
              setI(0)
              setPlaying(false)
            }}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="ct-head">
        <code className="ct-object">{scenario.object}</code>
        {step.gen ? (
          <span className={`ct-gen${stale ? ' is-stale' : ''}`}>
            <span>
              generation <b>{step.gen[0]}</b>
            </span>
            <span>
              observedGeneration <b>{step.gen[1]}</b>
            </span>
            <em>{stale ? 'stale' : 'current'}</em>
          </span>
        ) : (
          <span className="ct-gen">
            phase <b>{step.phase}</b>
          </span>
        )}
      </div>

      <motion.div layout className={`ct-conds${stale ? ' is-stale' : ''}`}>
        <AnimatePresence initial={false} mode="popLayout">
          {step.conditions.map((c) => (
            <motion.div
              layout
              key={c.type}
              className={`ct-cond is-${healthy(c)}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="ct-row">
                <span className="ct-type">{c.type}</span>
                <motion.span key={c.status} className="ct-status" initial={{ scale: 1.35 }} animate={{ scale: 1 }}>
                  {c.status}
                </motion.span>
              </div>
              {c.reason && (
                <motion.div key={c.reason} className="ct-reason" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
                  {c.reason}
                </motion.div>
              )}
              {c.message && <div className="ct-message">{c.message}</div>}
              <motion.div key={c.at} className="ct-time" initial={{ color: 'var(--ax-warn)' }} animate={{ color: 'var(--cc-muted)' }} transition={{ duration: 1.6 }}>
                lastTransitionTime {c.at}
              </motion.div>
            </motion.div>
          ))}
        </AnimatePresence>
        {step.conditions.length === 0 && <div className="ct-none">status.conditions: none yet</div>}
      </motion.div>

      <div className="ax-panel ct-cli">
        <div className="ct-cmd">$ {scenario.cmd}</div>
        <motion.div key={`${id}-${i}`} className={`ct-out${step.cliTone ? ` is-${step.cliTone}` : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {step.cli}
        </motion.div>
      </div>

      <AnimatePresence mode="wait">
        <motion.p key={`${id}-${i}`} className="dg-note ct-text" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {step.text}
        </motion.p>
      </AnimatePresence>

      <div className="dg-actions rv-actions">
        <button type="button" onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>
          Back
        </button>
        <button type="button" onClick={() => setI((n) => n + 1)} disabled={last}>
          Next
        </button>
        <span className="rv-dots" aria-label={`Step ${i + 1} of ${scenario.steps.length}`}>
          {scenario.steps.map((_, n) => (
            <i key={n} className={n === i ? 'is-on' : n < i ? 'is-done' : undefined} />
          ))}
        </span>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            if (last) setI(0)
            setPlaying((p) => !p)
          }}
        >
          {playing ? 'Pause' : last ? 'Replay' : 'Play'}
        </button>
      </div>
    </div>
  )
}
