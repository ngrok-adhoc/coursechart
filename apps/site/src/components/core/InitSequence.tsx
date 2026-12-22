import { motion } from 'motion/react'
import { useRef, useState } from 'react'
import { useInterval } from '../workloads/ui'

type Phase = 'idle' | 'wait' | 'migrate' | 'backoff' | 'app' | 'running'

interface Ctr {
  name: string
  image: string
  does: string
}

const INITS: Ctr[] = [
  { name: 'wait-for-db', image: 'busybox:1.36', does: 'until nc -z postgres 5432; do sleep 2; done' },
  { name: 'migrate', image: 'acme/web:2.4', does: './manage migrate' },
]
const APP: Ctr = { name: 'web', image: 'acme/web:2.4', does: './server' }

/** Seconds of simulated time per tick; the figure runs about five times faster than real time. */
const TICK = 1

/**
 * A pod with two init containers in front of its app. Create it with the database down or a migration that fails, and
 * watch the STATUS column walk through Init:0/2, Init:1/2, Init:CrashLoopBackOff and PodInitializing.
 */
export function InitSequence() {
  const [dbUp, setDbUp] = useState(false)
  const [migrationOk, setMigrationOk] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [clock, setClock] = useState(0)
  const [restarts, setRestarts] = useState(0)
  const [wait, setWait] = useState(0)
  const [events, setEvents] = useState<{ id: number; at: number; text: string; tone?: string }[]>([])
  const nextId = useRef(0)
  const phaseAt = useRef(0)

  const log = (text: string, tone?: string, at = clock) => setEvents((l) => [{ id: nextId.current++, at, text, tone }, ...l].slice(0, 6))
  const go = (p: Phase, at: number) => {
    phaseAt.current = at
    setPhase(p)
  }

  useInterval(
    () => {
      const t = clock + TICK
      setClock(t)
      const inPhase = t - phaseAt.current
      if (phase === 'wait' && dbUp && inPhase >= 2) {
        log('wait-for-db exited 0: postgres answers on 5432', 'good', t)
        log('kubelet: starting init container migrate', undefined, t)
        go('migrate', t)
      } else if (phase === 'wait' && inPhase % 4 === 0) {
        log('wait-for-db: still no answer on postgres:5432', 'warn', t)
      } else if (phase === 'migrate' && inPhase >= 3) {
        if (migrationOk) {
          log('migrate exited 0: schema at version 42', 'good', t)
          log('kubelet: all init containers succeeded, starting web', undefined, t)
          go('app', t)
        } else {
          const delay = Math.min(10 * 2 ** restarts, 300)
          setWait(delay)
          log(`migrate exited 1: relation "orders" already exists`, 'bad', t)
          log(`Back-off ${delay}s restarting failed init container migrate`, 'warn', t)
          go('backoff', t)
        }
      } else if (phase === 'backoff' && inPhase >= wait / 5) {
        setRestarts((r) => r + 1)
        log('kubelet: restarting migrate (init containers use OnFailure)', undefined, t)
        go('migrate', t)
      } else if (phase === 'app' && inPhase >= 2) {
        log('web started: pod Ready', 'good', t)
        go('running', t)
      }
    },
    phase === 'idle' || phase === 'running' ? null : 600,
  )

  const create = () => {
    setClock(0)
    setRestarts(0)
    setEvents([])
    phaseAt.current = 0
    setPhase('wait')
    setEvents([
      { id: nextId.current++, at: 0, text: 'kubelet: starting init container wait-for-db' },
      { id: nextId.current++, at: 0, text: 'Scheduled to node-b, volumes and network ready' },
    ])
  }
  const reset = () => {
    setPhase('idle')
    setEvents([])
    setClock(0)
    setRestarts(0)
  }

  const status =
    phase === 'idle'
      ? null
      : phase === 'wait'
        ? 'Init:0/2'
        : phase === 'migrate'
          ? 'Init:1/2'
          : phase === 'backoff'
            ? restarts > 0
              ? 'Init:CrashLoopBackOff'
              : 'Init:Error'
            : phase === 'app'
              ? 'PodInitializing'
              : 'Running'
  const ready = phase === 'running' ? '1/1' : '0/1'
  const stateOf = (i: number): 'waiting' | 'running' | 'done' | 'bad' => {
    const order: Phase[] = ['wait', 'migrate', 'app']
    const at = phase === 'backoff' ? 1 : phase === 'running' ? 3 : order.indexOf(phase)
    if (phase === 'idle') return 'waiting'
    if (phase === 'backoff' && i === 1) return 'bad'
    if (i < at) return 'done'
    if (i === at) return 'running'
    return 'waiting'
  }

  const cards = [...INITS, APP]
  return (
    <div className="dg cx">
      <div className="dg-controls">
        <label className="dg-field dg-check">
          <input type="checkbox" checked={dbUp} onChange={(e) => setDbUp(e.target.checked)} />
          <span>postgres is up</span>
        </label>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={migrationOk} onChange={(e) => setMigrationOk(e.target.checked)} />
          <span>the migration is idempotent</span>
        </label>
      </div>

      <div className="cx-chain">
        {cards.map((c, i) => {
          const s = stateOf(i)
          return (
            <motion.div key={c.name} layout className={`cx-ctr cx-step is-${s === 'bad' ? 'failed' : s}`}>
              <div className="cx-ctr-head">
                <span className="cx-mono">{c.name}</span>
                <span className="cx-kind">{i < 2 ? `init ${i + 1}/2` : 'app'}</span>
              </div>
              <span className="cx-cmd">{c.does}</span>
              <span className="cx-state">
                {s === 'done' ? (i < 2 ? 'Terminated: Completed' : 'Running') : s === 'running' ? 'Running' : s === 'bad' ? `Error, ${restarts} restart${restarts === 1 ? '' : 's'}` : 'Waiting: PodInitializing'}
              </span>
            </motion.div>
          )
        })}
      </div>

      <div className="cx-conds">
        <span className={phase === 'app' || phase === 'running' ? 'is-true' : ''}>Initialized {phase === 'app' || phase === 'running' ? 'True' : 'False'}</span>
        <span className={phase === 'running' ? 'is-true' : ''}>Ready {phase === 'running' ? 'True' : 'False'}</span>
        <span className="cx-muted">phase {phase === 'running' || phase === 'app' ? 'Running' : 'Pending'}</span>
        {phase === 'backoff' && <span className="cx-muted">retry in {Math.max(0, Math.ceil(wait - (clock - phaseAt.current) * 5))}s</span>}
      </div>

      <div className={`wl-status${status?.startsWith('Init:C') || status === 'Init:Error' ? ' is-bad' : status === 'Running' ? ' is-good' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl get pod web-6d4f-m9xkq</span>
        <span>{status ? `READY ${ready}   STATUS ${status}   RESTARTS ${phase === 'app' || phase === 'running' ? 0 : restarts}` : 'No resources found in default namespace.'}</span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={phase !== 'idle'} onClick={create}>
          Create the pod
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>

      <ol className="dg-events wl-events cx-events" aria-live="polite">
        {events.map((e) => (
          <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
            <time>{e.at * 5}s</time>
            <span>{e.text}</span>
          </motion.li>
        ))}
        {!events.length && <li className="cx-muted">Leave postgres down and create the pod. Then tick the boxes while it waits.</li>}
      </ol>
    </div>
  )
}
