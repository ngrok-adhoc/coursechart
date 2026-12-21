import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Segment } from '../workloads/ui'

type Form = 'exec form' | 'shell form' | 'script' | 'script + exec' | 'tini'
type Handler = 'yes' | 'no'

interface Setup {
  dockerfile: string[]
  /** The process tree inside the container, PID 1 first. */
  tree: { pid: number; cmd: string }[]
}

const SETUPS: Record<Form, Setup> = {
  'exec form': { dockerfile: ['CMD ["node", "server.js"]'], tree: [{ pid: 1, cmd: 'node server.js' }] },
  'shell form': {
    dockerfile: ['CMD node server.js'],
    tree: [
      { pid: 1, cmd: '/bin/sh -c "node server.js"' },
      { pid: 7, cmd: 'node server.js' },
    ],
  },
  script: {
    dockerfile: ['CMD ["./start.sh"]', '# start.sh', './migrate && node server.js'],
    tree: [
      { pid: 1, cmd: '/bin/sh ./start.sh' },
      { pid: 7, cmd: 'node server.js' },
    ],
  },
  'script + exec': {
    dockerfile: ['CMD ["./start.sh"]', '# start.sh', './migrate && exec node server.js'],
    tree: [{ pid: 1, cmd: 'node server.js' }],
  },
  tini: {
    dockerfile: ['ENTRYPOINT ["tini", "--"]', 'CMD ["node", "server.js"]'],
    tree: [
      { pid: 1, cmd: 'tini -- node server.js' },
      { pid: 7, cmd: 'node server.js' },
    ],
  },
}

interface Result {
  /** Which process in the tree the signal reaches before it stops. */
  reaches: number
  /** What the last process it reached does with it. */
  verdict: string
  code: number
  seconds: number
}

/**
 * The kernel only delivers a signal to PID 1 if PID 1 installed a handler for it. A shell or wrapper script as PID 1
 * neither handles SIGTERM nor passes it on, and tini forwards it to its child.
 */
function outcome(form: Form, handler: Handler): Result {
  const tree = SETUPS[form].tree
  if (form === 'shell form' || form === 'script') {
    return { reaches: 0, verdict: 'The shell is PID 1. It has no SIGTERM handler and does not pass the signal on, so the app never hears it.', code: 137, seconds: 30 }
  }
  const app = tree.length - 1
  if (handler === 'yes') {
    return { reaches: app, verdict: 'The app catches SIGTERM, finishes its requests and exits on its own.', code: 0, seconds: 1.4 }
  }
  if (form === 'tini') {
    return { reaches: app, verdict: 'tini forwards SIGTERM. The app has no handler, so the default action kills it straight away, in-flight requests and all.', code: 143, seconds: 0.2 }
  }
  return { reaches: app, verdict: 'The app is PID 1 with no SIGTERM handler, and the kernel drops signals PID 1 has not asked for. It keeps running.', code: 137, seconds: 30 }
}

type Phase = 'idle' | 'signal' | 'wait' | 'done'

/**
 * How a Dockerfile's CMD decides which process is PID 1, and so whether SIGTERM reaches the app. Lessons use it as
 * <SignalDelivery />.
 */
export function SignalDelivery() {
  const [form, setForm] = useState<Form>('shell form')
  const [handler, setHandler] = useState<Handler>('yes')
  const [phase, setPhase] = useState<Phase>('idle')
  const [run, setRun] = useState(0)
  const setup = SETUPS[form]
  const r = outcome(form, handler)
  const killed = r.code === 137

  useEffect(() => {
    if (phase === 'signal') {
      const id = window.setTimeout(() => setPhase(killed ? 'wait' : 'done'), 400 + setup.tree.length * 450)
      return () => window.clearTimeout(id)
    }
    if (phase === 'wait') {
      const id = window.setTimeout(() => setPhase('done'), 1800)
      return () => window.clearTimeout(id)
    }
  }, [phase, killed, setup.tree.length])

  const pick = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setPhase('idle')
  }
  const send = () => {
    setRun((n) => n + 1)
    setPhase('signal')
  }
  const active = phase !== 'idle'

  return (
    <div className="dg ro">
      <div className="dg-controls">
        <Segment label="CMD" value={form} options={['exec form', 'shell form', 'script', 'script + exec', 'tini'] as const} onChange={pick(setForm)} />
        <Segment label="app handles SIGTERM" value={handler} options={['yes', 'no'] as const} onChange={pick(setHandler)} />
      </div>

      <div className="ro-signal">
        <pre className="ro-dockerfile" aria-label="Dockerfile">
          {setup.dockerfile.map((line) => (
            <span key={line} className={line.startsWith('#') ? 'is-comment' : undefined}>
              {line}
            </span>
          ))}
        </pre>

        <div className="ro-proc">
          <div className="ro-proc-head">
            <span className="wl-kind">Container</span>
            <span className="wl-muted wl-mono">ps</span>
          </div>
          <div className="ro-kubelet">
            <span>kubelet</span>
            <AnimatePresence>
              {active && (
                <motion.span key={`t${run}`} className="ro-sig is-term" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                  SIGTERM
                </motion.span>
              )}
              {phase !== 'idle' && phase !== 'signal' && killed && (
                <motion.span key={`k${run}`} className="ro-sig is-kill" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: phase === 'done' ? 0 : 1.4 }}>
                  SIGKILL after 30s
                </motion.span>
              )}
            </AnimatePresence>
          </div>
          <ol className="ro-tree">
            {setup.tree.map((proc, i) => {
              const hit = active && i <= r.reaches
              const stopped = active && i === r.reaches && (r.code !== 0 || phase === 'done')
              const deaf = active && i === r.reaches && killed
              return (
                <li key={proc.pid} style={{ marginLeft: i * 18 }}>
                  <motion.div
                    key={`${run}-${proc.pid}`}
                    className={`ro-procrow${phase === 'done' ? (r.code === 0 ? ' is-ok' : ' is-dead') : hit ? ' is-hit' : ''}`}
                    initial={false}
                    animate={hit ? { x: [0, -3, 3, 0] } : { x: 0 }}
                    transition={{ delay: 0.3 + i * 0.45, duration: 0.3 }}
                  >
                    <span className="ro-pid">PID {proc.pid}</span>
                    <span className="wl-mono">{proc.cmd}</span>
                    {deaf && phase !== 'done' && (
                      <motion.span className="ro-flag is-warn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + i * 0.45 }}>
                        ignored
                      </motion.span>
                    )}
                    {stopped && !deaf && (
                      <motion.span className={`ro-flag ${r.code === 0 ? 'is-ok' : 'is-bad'}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 + i * 0.45 }}>
                        {r.code === 0 ? 'draining' : 'killed by SIGTERM'}
                      </motion.span>
                    )}
                  </motion.div>
                </li>
              )
            })}
          </ol>
        </div>
      </div>

      <p className="dg-note" aria-live="polite">
        {phase === 'idle' ? 'Pick how the image starts the app, then send the signal the kubelet sends on delete.' : r.verdict}
      </p>

      <div className={`wl-status${phase === 'done' ? (r.code === 0 ? ' is-good' : ' is-bad') : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl delete pod web</span>
        <span>
          {phase === 'done'
            ? `pod "web" deleted after ${r.seconds}s · container exit code ${r.code}${r.code === 137 ? ' (128 + 9, SIGKILL)' : r.code === 143 ? ' (128 + 15, SIGTERM)' : ''}`
            : phase === 'idle'
              ? ''
              : phase === 'wait'
                ? 'waiting out terminationGracePeriodSeconds…'
                : 'pod "web" terminating…'}
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={send} disabled={phase === 'signal' || phase === 'wait'}>
          Delete the pod <small>SIGTERM to PID 1</small>
        </button>
      </div>
    </div>
  )
}
