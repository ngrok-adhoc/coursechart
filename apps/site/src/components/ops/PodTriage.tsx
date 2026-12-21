import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Chips } from './ui'

const STAGES = ['Accepted', 'Scheduled', 'Image pulled', 'Container created', 'Running', 'Ready'] as const

interface Case {
  /** What `kubectl get pods` shows in STATUS and READY. */
  status: string
  ready: string
  /** Index of the stage that fails; stages before it passed. */
  stuck: number
  /** Whether the failed stage keeps being retried, in a loop back to an earlier stage. */
  loopTo?: number
  who: string
  run: string
  /** Output lines, with the line that holds the answer marked by a leading >. */
  out: string[]
  fix: string
}

const CASES: Record<string, Case> = {
  pending: {
    status: 'Pending',
    ready: '0/1',
    stuck: 1,
    who: 'The scheduler: no node passed its filters.',
    run: 'kubectl describe pod web-9f2c-qz7lm',
    out: ['Node:         <none>', 'Status:       Pending', 'Events:', '  Type     Reason            From               Message', '> Warning  FailedScheduling  default-scheduler  0/3 nodes are available: 3 Insufficient cpu.'],
    fix: 'Lower the CPU request, add capacity, or check node selectors and taints.',
  },
  pull: {
    status: 'ImagePullBackOff',
    ready: '0/1',
    stuck: 2,
    loopTo: 2,
    who: 'The kubelet, relaying what the registry said.',
    run: 'kubectl describe pod web-5c8b-p8dzm',
    out: ['Containers:', '  web:', '    State:          Waiting', '      Reason:       ImagePullBackOff', 'Events:', '> Warning  Failed  kubelet  Failed to pull image "ghcr.io/acme/web:2.50": not found', '  Normal   BackOff kubelet  Back-off pulling image "ghcr.io/acme/web:2.50"'],
    fix: 'Fix the tag, or add imagePullSecrets if the message says unauthorized.',
  },
  config: {
    status: 'CreateContainerConfigError',
    ready: '0/1',
    stuck: 3,
    who: 'The kubelet: it can’t build the container’s environment or volumes.',
    run: 'kubectl describe pod web-6d4f-m9xkq',
    out: ['    State:          Waiting', '      Reason:       CreateContainerConfigError', 'Events:', '> Warning  Failed  kubelet  Error: configmap "web-config" not found'],
    fix: 'Create the missing ConfigMap or Secret, or fix the key the pod refers to.',
  },
  crash: {
    status: 'CrashLoopBackOff',
    ready: '0/1',
    stuck: 4,
    loopTo: 3,
    who: 'Your app: it started, then exited.',
    run: 'kubectl logs web-7d9f-x2k4q --previous',
    out: ['starting web 2.4', 'connecting to postgres:5432', '> panic: dial tcp 10.96.0.12:5432: connect: connection refused'],
    fix: 'Read the crash in the previous container’s logs. describe shows the exit code under Last State.',
  },
  oom: {
    status: 'OOMKilled',
    ready: '0/1',
    stuck: 4,
    loopTo: 3,
    who: 'The kernel: the container went over its memory limit.',
    run: 'kubectl describe pod web-7d9f-h4vns',
    out: ['    State:          Waiting', '      Reason:       CrashLoopBackOff', '    Last State:     Terminated', '>     Reason:       OOMKilled', '      Exit Code:    137', '    Limits:', '      memory:  128Mi'],
    fix: 'Raise the memory limit or find what uses the memory. The logs often end mid-line, with no error.',
  },
  unready: {
    status: 'Running',
    ready: '0/1',
    stuck: 5,
    who: 'The kubelet’s readiness probe: the app runs but says it can’t serve.',
    run: 'kubectl describe pod web-7d9f-p8dzm',
    out: ['Conditions:', '  Ready             False', 'Events:', '> Warning  Unhealthy  kubelet  Readiness probe failed: HTTP probe failed with statuscode: 503'],
    fix: 'The pod is left out of its Services until the probe passes. Check what the app needs before it reports ready.',
  },
}
type CaseId = keyof typeof CASES

const LABEL: Record<CaseId, string> = {
  pending: 'Pending',
  pull: 'ImagePullBackOff',
  config: 'CreateContainerConfigError',
  crash: 'CrashLoopBackOff',
  oom: 'OOMKilled',
  unready: 'Running 0/1',
}

/**
 * Pick a pod STATUS and see which stage of starting a pod failed, who reported it, and the one command whose
 * output holds the answer. Lessons use it as <PodTriage />.
 */
export function PodTriage() {
  const [id, setId] = useState<CaseId>('pending')
  const c = CASES[id]

  return (
    <div className="dg ops ops-triage">
      <Chips label="Status" value={id} options={Object.keys(CASES) as CaseId[]} onChange={setId} format={(k) => LABEL[k]} />

      <div className="ops-term">
        <pre>
          <span className="ops-dollar">$</span> kubectl get pods{'\n'}
          <span className="ops-muted">{'NAME'.padEnd(18)}READY   STATUS</span>
          {'\n'}
          {c.run.split(' ').find((w) => w.startsWith('web-'))!.padEnd(18)}
          {c.ready.padEnd(8)}
          <motion.span key={id} className="ops-err" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {c.status}
          </motion.span>
        </pre>
      </div>

      <ol className="ops-lane" aria-label="Stages of starting a pod">
        {STAGES.map((s, i) => {
          const state = i < c.stuck ? 'pass' : i === c.stuck ? 'fail' : 'idle'
          const looping = c.loopTo !== undefined && i > c.loopTo && i <= c.stuck
          return (
            <li key={s} className={`ops-lane-step is-${state}${looping ? ' is-loop' : ''}`}>
              <motion.span
                className="ops-lane-dot"
                animate={state === 'fail' ? { scale: [1, 1.25, 1], boxShadow: ['0 0 0px #ff8a9a', '0 0 16px #ff8a9a', '0 0 0px #ff8a9a'] } : { scale: 1, boxShadow: '0 0 0px rgba(0,0,0,0)' }}
                transition={state === 'fail' ? { duration: 1.4, repeat: Infinity } : { duration: 0.2 }}
              />
              <span className="ops-lane-name">{s}</span>
            </li>
          )
        })}
      </ol>
      {c.loopTo !== undefined && (
        <div className="ops-lane-loop">
          ↻ retried with a growing back-off: {STAGES[c.loopTo]}
          {c.loopTo !== c.stuck && ` → ${STAGES[c.stuck]}`}
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div key={id} className="ops-triage-body" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
          <div className="ops-triage-who">
            <span className="ops-caption">Who says so</span>
            <b>{c.who}</b>
          </div>
          <div className="ops-term">
            <pre>
              <span className="ops-dollar">$</span> {c.run}
              {'\n'}
              {c.out.map((l, i) => (
                <span key={i} className={l.startsWith('>') ? 'ops-key-line' : 'ops-muted'}>
                  {l.replace(/^>/, ' ')}
                  {'\n'}
                </span>
              ))}
            </pre>
          </div>
          <p className="dg-note">{c.fix}</p>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
