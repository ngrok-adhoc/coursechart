import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useReducer } from 'react'

interface Desired {
  tag: string
  replicas: number
  worker: boolean
}
interface Commit {
  sha: string
  msg: string
  desired: Desired
}
interface Live {
  web: { tag: string; replicas: number }
  svc: boolean
  worker: boolean
}
interface Log {
  id: number
  who: 'you' | 'git' | 'agent'
  text: string
}
interface State {
  commits: Commit[]
  /** The newest commit the agent has fetched. */
  seen: string
  /** The commit the agent last synced. */
  synced: string
  live: Live
  auto: boolean
  selfHeal: boolean
  prune: boolean
  /** Seconds until the next poll of the repository. */
  poll: number
  /** Ticks the live state has differed from Git, for self-heal's short delay. */
  drift: number
  /** Resource names the agent is applying right now, for the pulse. */
  busy: string[]
  log: Log[]
}

type Action =
  | { type: 'tick' }
  | { type: 'commit'; msg: string; change: Partial<Desired> }
  | { type: 'edit' }
  | { type: 'delete-svc' }
  | { type: 'sync' }
  | { type: 'toggle'; key: 'auto' | 'selfHeal' | 'prune' }
  | { type: 'reset' }

const POLL = 6
const FIRST: Commit = { sha: 'a1f9c2e', msg: 'Add web, worker and service', desired: { tag: '1.4.0', replicas: 2, worker: true } }

const initial = (): State => ({
  commits: [FIRST],
  seen: FIRST.sha,
  synced: FIRST.sha,
  live: { web: { tag: '1.4.0', replicas: 2 }, svc: true, worker: true },
  auto: true,
  selfHeal: false,
  prune: false,
  poll: POLL,
  drift: 0,
  busy: [],
  log: [],
})

function say(s: State, who: Log['who'], text: string): Log[] {
  return [{ id: (s.log[0]?.id ?? 0) + 1, who, text }, ...s.log].slice(0, 5)
}

function sha(n: number) {
  return ((n * 2654435761) >>> 0).toString(16).padStart(8, '0').slice(0, 7)
}

type Res = 'web' | 'svc' | 'worker'
type ResStatus = 'synced' | 'outofsync' | 'missing' | 'prune'

/** Compares the live objects with the commit the agent has fetched, resource by resource. */
function compare(s: State): Record<Res, ResStatus | null> {
  const d = s.commits.find((c) => c.sha === s.seen)!.desired
  return {
    web: s.live.web.tag === d.tag && s.live.web.replicas === d.replicas ? 'synced' : 'outofsync',
    svc: s.live.svc ? 'synced' : 'missing',
    worker: d.worker ? (s.live.worker ? 'synced' : 'missing') : s.live.worker ? 'prune' : null,
  }
}

function syncTo(s: State, why: string): State {
  const d = s.commits.find((c) => c.sha === s.seen)!.desired
  const st = compare(s)
  const busy = (Object.keys(st) as Res[]).filter((r) => st[r] === 'outofsync' || st[r] === 'missing' || (st[r] === 'prune' && s.prune))
  const applied = busy.filter((r) => st[r] !== 'prune')
  const pruned = busy.filter((r) => st[r] === 'prune')
  const kept = st.worker === 'prune' && !s.prune
  return {
    ...s,
    synced: s.seen,
    drift: 0,
    busy,
    live: { web: { tag: d.tag, replicas: d.replicas }, svc: true, worker: d.worker || kept },
    log: say(
      s,
      'agent',
      `${why}: synced to ${s.seen}${applied.length ? `, applied ${applied.join(', ')}` : ''}${pruned.length ? `, pruned ${pruned.join(', ')}` : ''}${kept ? '. worker is gone from Git but prune is off, so it stays.' : '.'}`,
    ),
  }
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial()
    case 'toggle':
      return { ...s, [a.key]: !s[a.key] }
    case 'commit': {
      const head = s.commits[0]
      const c: Commit = { sha: sha(s.commits.length + 7), msg: a.msg, desired: { ...head.desired, ...a.change } }
      return { ...s, commits: [c, ...s.commits].slice(0, 4), log: say(s, 'you', `git push: ${c.sha} ${a.msg}`) }
    }
    case 'edit':
      return { ...s, live: { ...s.live, web: { ...s.live.web, replicas: 5 } }, log: say(s, 'you', 'kubectl scale deployment web --replicas=5') }
    case 'delete-svc':
      return { ...s, live: { ...s.live, svc: false }, log: say(s, 'you', 'kubectl delete service web') }
    case 'sync':
      return syncTo(s, 'Manual sync')
    case 'tick': {
      let n: State = { ...s, busy: [], poll: s.poll - 1 }
      if (n.poll <= 0) {
        n.poll = POLL
        const head = n.commits[0].sha
        if (head !== n.seen) n = { ...n, seen: head, log: say(n, 'git', `Fetched ${head}: Git has a new revision.`) }
      }
      const st = compare(n)
      const outOfSync = Object.values(st).some((v) => v === 'outofsync' || v === 'missing' || (v === 'prune' && n.prune))
      if (!outOfSync) return { ...n, drift: 0 }
      if (!n.auto) return n
      // Automated sync runs once per new commit. Re-syncing the same commit after a live change needs self-heal.
      if (n.seen !== n.synced) return syncTo(n, 'New commit')
      if (n.selfHeal) {
        if (n.drift >= 2) return syncTo(n, 'Self-heal')
        return { ...n, drift: n.drift + 1 }
      }
      return n
    }
  }
}

const LABEL: Record<ResStatus, string> = { synced: 'Synced', outofsync: 'OutOfSync', missing: 'OutOfSync · missing', prune: 'OutOfSync · requires pruning' }

/**
 * A GitOps agent such as Argo CD or Flux: it fetches the repository, compares it with the cluster,
 * and syncs, with switches for automated sync, self-heal and prune. Lessons use it as <GitOpsLoop />.
 */
export function GitOpsLoop() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)
  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), 1000)
    return () => window.clearInterval(t)
  }, [])
  const st = compare(s)
  const appStatus = Object.values(st).every((v) => v === 'synced' || v === null) ? 'Synced' : 'OutOfSync'
  const head = s.commits[0]
  const nextTag = `1.4.${Number(head.desired.tag.split('.')[2]) + 1}`
  const live = s.live

  return (
    <div className="dg eco eco-gitops">
      <div className="eco-gitops-switches" role="group" aria-label="Sync policy">
        {(
          [
            ['auto', 'automated', 'sync new commits by itself'],
            ['selfHeal', 'selfHeal', 'undo changes made in the cluster'],
            ['prune', 'prune', 'delete what Git no longer lists'],
          ] as const
        ).map(([key, label, hint]) => (
          <label key={key} className={`eco-switch${s[key] ? ' is-on' : ''}${key !== 'auto' && !s.auto ? ' is-idle' : ''}`}>
            <input type="checkbox" checked={s[key]} onChange={() => dispatch({ type: 'toggle', key })} />
            <i aria-hidden />
            <span>
              <code>{label}</code>
              <small>{hint}</small>
            </span>
          </label>
        ))}
      </div>

      <div className="eco-gitops-row">
        <div className="eco-panel eco-gitops-git">
          <div className="eco-caption">
            Git <span>main branch</span>
          </div>
          <ol className="eco-commits">
            <AnimatePresence initial={false}>
              {s.commits.map((c) => (
                <motion.li
                  key={c.sha}
                  layout
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`${c.sha === s.seen ? 'is-seen' : ''}${c.sha === s.synced ? ' is-synced' : ''}`}
                >
                  <code>{c.sha}</code>
                  <span>{c.msg}</span>
                  {c === head && <em>HEAD</em>}
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
        </div>

        <div className="eco-gitops-agent">
          <div className="eco-pipe" aria-hidden>
            <motion.i key={`in-${s.seen}`} initial={{ x: '-100%', opacity: 1 }} animate={{ x: '400%', opacity: 0 }} transition={{ duration: 1.1 }} />
          </div>
          <div className={`eco-agent is-${appStatus === 'Synced' ? 'good' : 'warn'}`}>
            <svg viewBox="0 0 64 64" className="eco-agent-ring" aria-hidden>
              <circle cx="32" cy="32" r="28" className="eco-ring-track" />
              <motion.circle
                cx="32"
                cy="32"
                r="28"
                className="eco-ring-fill"
                initial={false}
                animate={{ pathLength: s.poll / POLL }}
                transition={{ duration: 0.9, ease: 'linear' }}
              />
            </svg>
            <div className="eco-agent-body">
              <strong>agent</strong>
              <small>poll in {s.poll}s</small>
            </div>
          </div>
          <div className={`eco-agent-status is-${appStatus === 'Synced' ? 'good' : 'warn'}`}>{appStatus}</div>
          <div className="eco-pipe" aria-hidden>
            {s.busy.length > 0 && <motion.i key={`out-${s.log[0]?.id}`} initial={{ x: '-100%', opacity: 1 }} animate={{ x: '400%', opacity: 0 }} transition={{ duration: 0.9 }} />}
          </div>
        </div>

        <div className="eco-panel eco-gitops-cluster">
          <div className="eco-caption">
            cluster <span>live objects</span>
          </div>
          <div className="eco-live">
            {(
              [
                ['web', 'Deployment web', `web:${live.web.tag} · ${live.web.replicas} replicas`, true],
                ['svc', 'Service web', 'port 80', live.svc],
                ['worker', 'Deployment worker', 'worker:2.1.0', live.worker],
              ] as const
            ).map(([id, name, detail, present]) => {
              const status = st[id]
              if (!present && status !== 'missing') return null
              return (
                <motion.div
                  key={id}
                  layout
                  className={`eco-obj is-${status ?? 'synced'}${!present ? ' is-gone' : ''}${s.busy.includes(id) ? ' is-busy' : ''}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                >
                  <div className="eco-obj-top">
                    <span>{name}</span>
                    {status && <em>{LABEL[status]}</em>}
                  </div>
                  <div className="eco-obj-meta">{present ? detail : 'not in the cluster'}</div>
                </motion.div>
              )
            })}
          </div>
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => dispatch({ type: 'commit', msg: `Bump web to ${nextTag}`, change: { tag: nextTag } })}>
          Commit <small>new image tag</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'commit', msg: 'Scale web to 3', change: { replicas: 3 } })} disabled={head.desired.replicas === 3}>
          Commit <small>replicas: 3</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'commit', msg: 'Remove worker.yaml', change: { worker: false } })} disabled={!head.desired.worker}>
          Commit <small>delete worker.yaml</small>
        </button>
        <button type="button" className="is-bad" onClick={() => dispatch({ type: 'edit' })}>
          kubectl scale <small>web to 5</small>
        </button>
        <button type="button" className="is-bad" onClick={() => dispatch({ type: 'delete-svc' })} disabled={!live.svc}>
          kubectl delete <small>service web</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'sync' })}>
          Sync now
        </button>
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>

      <ol className="dg-events eco-log" aria-live="polite">
        {s.log.length === 0 && <li className="eco-empty">Push a commit, or change the cluster by hand.</li>}
        <AnimatePresence initial={false}>
          {s.log.map((l) => (
            <motion.li key={l.id} className={`who-${l.who}`} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              <time>{l.who}</time>
              {l.text}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </div>
  )
}
