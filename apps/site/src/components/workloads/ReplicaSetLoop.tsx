import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { EventLog, type LogEntry, Stepper, suffix } from './ui'

type PodState = 'starting' | 'running' | 'terminating'

interface Pod {
  name: string
  app: 'web' | 'debug'
  owned: boolean
  state: PodState
  born: number
}

interface Sim {
  replicas: number
  pods: Pod[]
  events: LogEntry[]
  nextEvent: number
  clock: number
  /** What the controller did on its last pass, shown on the loop. */
  stage: 'idle' | 'adopt' | 'create' | 'delete' | 'kubelet'
}

const RS = 'web'
const TICK_MS = 800

const matches = (p: Pod) => p.app === 'web' && p.state !== 'terminating'

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

function initial(): Sim {
  return {
    replicas: 3,
    pods: [0, 1, 2].map((born) => ({ name: `${RS}-${suffix()}`, app: 'web', owned: true, state: 'running', born })),
    events: [],
    nextEvent: 0,
    clock: 3,
    stage: 'idle',
  }
}

/** One pass of the ReplicaSet controller, or of the kubelets when the controller has nothing to do. Returns null when everything is settled. */
function tick(sim: Sim): Sim | null {
  const clock = sim.clock + 1
  const orphans = sim.pods.filter((p) => matches(p) && !p.owned)
  if (orphans.length) {
    const names = new Set(orphans.map((p) => p.name))
    let next: Sim = { ...sim, clock, stage: 'adopt', pods: sim.pods.map((p) => (names.has(p.name) ? { ...p, owned: true } : p)) }
    for (const p of orphans) next = log(next, `Adopted ${p.name}: it matches app=web and has no owner`, 'warn')
    return next
  }

  const mine = sim.pods.filter(matches)
  if (mine.length < sim.replicas) {
    const add = Array.from({ length: sim.replicas - mine.length }, (_, i) => ({ name: `${RS}-${suffix()}`, app: 'web' as const, owned: true, state: 'starting' as const, born: clock + i }))
    let next: Sim = { ...sim, clock, stage: 'create', pods: [...sim.pods, ...add] }
    for (const p of add) next = log(next, `Created pod: ${p.name}`, 'good')
    return next
  }
  if (mine.length > sim.replicas) {
    // Pods that aren't running yet go first, then the newest.
    const victims = [...mine].sort((a, b) => Number(a.state === 'running') - Number(b.state === 'running') || b.born - a.born).slice(0, mine.length - sim.replicas)
    const names = new Set(victims.map((p) => p.name))
    let next: Sim = { ...sim, clock, stage: 'delete', pods: sim.pods.map((p) => (names.has(p.name) ? { ...p, state: 'terminating' } : p)) }
    for (const p of victims) next = log(next, `Deleted pod: ${p.name}`, 'bad')
    return next
  }

  if (sim.pods.some((p) => p.state !== 'running')) {
    return { ...sim, clock, stage: 'kubelet', pods: sim.pods.filter((p) => p.state !== 'terminating').map((p) => ({ ...p, state: 'running' })) }
  }
  return sim.stage === 'idle' ? null : { ...sim, stage: 'idle' }
}

/**
 * A ReplicaSet reconciling: change replicas, delete or relabel its pods, or add a bare pod that matches its selector,
 * and watch it count, adopt, create and delete. Lessons use it as <ReplicaSetLoop />.
 */
export function ReplicaSetLoop() {
  const [sim, setSim] = useState(initial)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const id = window.setTimeout(() => setSim((s) => tick(s) ?? s), TICK_MS)
    return () => window.clearTimeout(id)
  }, [sim])

  const update = (fn: (s: Sim) => Sim) => setSim((s) => fn({ ...s, stage: 'idle' }))
  const pick = sim.pods.find((p) => p.name === selected && p.state !== 'terminating')
  const inSelector = sim.pods.filter((p) => p.app === 'web')
  const outside = sim.pods.filter((p) => p.app !== 'web')
  const have = sim.pods.filter(matches).length
  const diff = sim.replicas - have

  const remove = () =>
    pick &&
    update((s) =>
      log(
        { ...s, pods: s.pods.map((p) => (p.name === pick.name ? { ...p, state: 'terminating' } : p)) },
        `You deleted ${pick.name}`,
      ),
    )
  const relabel = () =>
    pick &&
    update((s) =>
      log(
        { ...s, pods: s.pods.map((p) => (p.name === pick.name ? { ...p, app: 'debug', owned: false } : p)) },
        `You relabeled ${pick.name} to app=debug. The ReplicaSet releases it.`,
      ),
    )
  const addBare = () =>
    update((s) => {
      const n = s.pods.filter((p) => p.name.startsWith('pod')).length + 1
      const pod: Pod = { name: `pod${n}`, app: 'web', owned: false, state: 'running', born: s.clock + 1 }
      return log({ ...s, clock: s.clock + 1, pods: [...s.pods, pod] }, `You created bare pod ${pod.name} with label app=web`)
    })

  const renderPod = (p: Pod) => (
    <motion.button
      layout
      type="button"
      key={p.name}
      className={`wl-rspod is-${p.state}${p.name === pick?.name ? ' is-picked' : ''}${p.owned ? '' : ' is-orphan'}`}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: p.state === 'terminating' ? 0.4 : 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      disabled={p.state === 'terminating'}
      aria-pressed={p.name === pick?.name}
      onClick={() => setSelected(p.name)}
    >
      <span className="wl-pod-name">{p.name}</span>
      <span className="wl-rspod-meta">
        <span className={p.app === 'web' ? 'wl-label is-match' : 'wl-label'}>app={p.app}</span>
        <span className="wl-muted">{p.state === 'terminating' ? 'Terminating' : p.state === 'starting' ? 'Pending' : 'Running'}</span>
      </span>
      <span className="wl-owner">{p.owned ? `owner: ReplicaSet/${RS}` : 'owner: none'}</span>
    </motion.button>
  )

  return (
    <div className="dg wl">
      <div className="dg-controls">
        <Stepper label="replicas" value={sim.replicas} min={0} max={6} onChange={(n) => update((s) => log({ ...s, replicas: n }, `You scaled ReplicaSet ${RS} to ${n}`))} />
        <div className={`wl-loop is-${sim.stage}`} aria-label="Reconcile loop">
          <span className="wl-loop-dot" />
          <span>
            want <b>{sim.replicas}</b> · have <b>{have}</b>
          </span>
          <span className="wl-loop-verdict">{diff > 0 ? `create ${diff}` : diff < 0 ? `delete ${-diff}` : 'in sync'}</span>
        </div>
      </div>

      <div className="wl-selector">
        <div className="wl-selector-head">
          <span className="wl-kind">ReplicaSet</span>
          <span className="wl-mono">{RS}</span>
          <span className="wl-label is-match">selector app=web</span>
        </div>
        <motion.div layout className="wl-rspods">
          <AnimatePresence mode="popLayout">{inSelector.map(renderPod)}</AnimatePresence>
          {!inSelector.length && <span className="wl-muted">No pods match the selector.</span>}
        </motion.div>
      </div>

      <AnimatePresence>
        {outside.length > 0 && (
          <motion.div className="wl-outside" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <div className="dg-caption">Outside the selector</div>
            <motion.div layout className="wl-rspods">
              <AnimatePresence mode="popLayout">{outside.map(renderPod)}</AnimatePresence>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="dg-actions">
        <button type="button" className="is-bad" disabled={!pick} onClick={remove}>
          Delete pod {pick && <small>{pick.name}</small>}
        </button>
        <button type="button" disabled={!pick || pick.app !== 'web'} onClick={relabel}>
          Relabel to <small>app=debug</small>
        </button>
        <button type="button" onClick={addBare}>
          Create a bare pod <small>app=web</small>
        </button>
        <button
          type="button"
          className="is-quiet"
          onClick={() => {
            setSelected(null)
            setSim(initial())
          }}
        >
          Reset
        </button>
      </div>
      {!pick && <p className="dg-note wl-hint">Tap a pod to pick it, then delete or relabel it.</p>}

      <EventLog events={sim.events} empty="The ReplicaSet is in sync. Change something and watch it react." />
    </div>
  )
}
