import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useEffect, useId, useReducer } from 'react'
import { Log, type LogLine, pushLog } from './ui'

type EvType = 'ADDED' | 'MODIFIED' | 'DELETED' | 'SYNC'
interface Site {
  name: string
  generation: number
  observed: number
  rv: number
}
interface Ev {
  id: number
  type: EvType
  name: string
  rv: number
  site: Site | null
}
interface Work {
  key: string
  /** Each worker turn has two steps: read from the cache, then act. */
  step: 'read' | 'act'
  queuedAs: number
}
type Watch = { state: 'open' } | { state: 'down'; ticks: number; long: boolean }

interface State {
  rv: number
  serial: number
  server: Site[]
  /** Changes the API server has committed but not yet streamed to this watch. */
  outbox: Ev[]
  watch: Watch
  lastRv: number
  fifo: Ev[]
  cache: Site[]
  queue: { key: string; id: number }[]
  worker: Work | null
  reconciles: number
  events: number
  log: LogLine[]
  names: number
}

type Action =
  | { type: 'tick' }
  | { type: 'create' }
  | { type: 'edit'; name: string }
  | { type: 'delete'; name: string }
  | { type: 'drop'; long: boolean }
  | { type: 'reset' }

const NAMES = ['shop', 'blog', 'docs', 'wiki', 'api', 'status', 'mail']
const TICK_MS = 900
const DOWN_TICKS = 4

function initial(): State {
  const server: Site[] = [
    { name: 'shop', generation: 2, observed: 2, rv: 410 },
    { name: 'blog', generation: 1, observed: 1, rv: 412 },
  ]
  return {
    rv: 412,
    serial: 1,
    server,
    outbox: [],
    watch: { state: 'open' },
    lastRv: 412,
    fifo: [],
    cache: server.map((s) => ({ ...s })),
    queue: [],
    worker: null,
    reconciles: 0,
    events: 0,
    log: [{ id: 0, text: 'Cache synced from LIST at resourceVersion 412. Watching for changes.', tone: 'good' }],
    names: 2,
  }
}

/** Commit a change at the API server: bump resourceVersion and queue the watch event. */
function commit(s: State, type: Exclude<EvType, 'SYNC'>, site: Site | null, name: string): State {
  const rv = s.rv + 1
  const stored = site ? { ...site, rv } : null
  const server = stored ? (s.server.some((x) => x.name === name) ? s.server.map((x) => (x.name === name ? stored : x)) : [...s.server, stored]) : s.server.filter((x) => x.name !== name)
  return { ...s, rv, server, serial: s.serial + 1, outbox: [...s.outbox, { id: s.serial, type, name, rv, site: stored }] }
}

function enqueue(s: State, key: string): State {
  if (s.queue.some((q) => q.key === key)) return { ...s, log: pushLog(s.log, `${key} is already queued, so the queue keeps one copy.`, 'warn') }
  return { ...s, serial: s.serial + 1, queue: [...s.queue, { key, id: s.serial }] }
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial()
    case 'create': {
      if (s.server.length >= 5) return s
      const name = NAMES.find((n) => !s.server.some((x) => x.name === n)) ?? `site-${s.names}`
      const next = commit(s, 'ADDED', { name, generation: 1, observed: 0, rv: 0 }, name)
      return { ...next, log: pushLog(s.log, `You created Website ${name}. resourceVersion ${next.rv}.`) }
    }
    case 'edit': {
      const cur = s.server.find((x) => x.name === a.name)
      if (!cur) return s
      const next = commit(s, 'MODIFIED', { ...cur, generation: cur.generation + 1 }, a.name)
      return { ...next, log: pushLog(s.log, `You edited ${a.name}'s spec. generation ${cur.generation + 1}.`) }
    }
    case 'delete': {
      if (!s.server.some((x) => x.name === a.name)) return s
      const next = commit(s, 'DELETED', null, a.name)
      return { ...next, log: pushLog(s.log, `You deleted ${a.name}.`, 'bad') }
    }
    case 'drop':
      if (s.watch.state === 'down') return s
      return {
        ...s,
        watch: { state: 'down', ticks: DOWN_TICKS, long: a.long },
        log: pushLog(s.log, a.long ? 'The watch connection dropped. It stays down for 6 minutes.' : 'The watch connection dropped for a few seconds.', 'bad'),
      }
    case 'tick':
      return tick(s)
  }
}

function tick(s0: State): State {
  let s = s0
  // Worker: read the object from the cache, then act on what it found.
  if (s.worker?.step === 'read') {
    s = { ...s, worker: { ...s.worker, step: 'act' } }
  } else if (s.worker?.step === 'act') {
    const key = s.worker.key
    const cached = s.cache.find((x) => x.name === key)
    s = { ...s, worker: null, reconciles: s.reconciles + 1 }
    if (!cached) {
      s = { ...s, log: pushLog(s.log, `Reconcile ${key}: not found. It was deleted, so there is nothing to do.`) }
    } else if (cached.observed < cached.generation) {
      const live = s.server.find((x) => x.name === key)
      if (live) {
        s = commit(s, 'MODIFIED', { ...live, observed: cached.generation }, key)
        s = { ...s, log: pushLog(s.log, `Reconcile ${key}: brought it up to generation ${cached.generation} and wrote status. That write is a change too.`, 'good') }
      }
    } else {
      s = { ...s, log: pushLog(s.log, `Reconcile ${key}: already matches its spec. Nothing to do.`, 'good') }
    }
  }
  if (!s.worker && s.queue.length) {
    const [head, ...rest] = s.queue
    s = { ...s, queue: rest, worker: { key: head.key, step: 'read', queuedAs: head.id } }
  }

  // Informer: pop one delta, update the cache, and hand the key to the event handler.
  if (s.fifo.length) {
    const [ev, ...rest] = s.fifo
    let cache = s.cache
    if (ev.type === 'DELETED') cache = cache.filter((x) => x.name !== ev.name)
    else if (ev.site) cache = cache.some((x) => x.name === ev.name) ? cache.map((x) => (x.name === ev.name ? ev.site! : x)) : [...cache, ev.site]
    s = enqueue({ ...s, fifo: rest, cache, events: s.events + 1 }, ev.name)
  }

  // Reflector: stream one change from the watch, or recover from a dropped connection.
  if (s.watch.state === 'open' && s.outbox.length) {
    const [ev, ...rest] = s.outbox
    s = { ...s, outbox: rest, fifo: [...s.fifo, ev], lastRv: ev.rv }
  } else if (s.watch.state === 'down') {
    const ticks = s.watch.ticks - 1
    if (ticks > 0) return { ...s, watch: { ...s.watch, ticks } }
    if (!s.watch.long) {
      return { ...s, watch: { state: 'open' }, log: pushLog(s.log, `Reconnected. The watch resumes from resourceVersion ${s.lastRv}, so nothing is missed.`, 'good') }
    }
    // History older than the API server keeps is gone: list everything again and replace the cache.
    let serial = s.serial
    const deleted = s.cache.filter((c) => !s.server.some((x) => x.name === c.name)).map((c): Ev => ({ id: serial++, type: 'DELETED', name: c.name, rv: s.rv, site: null }))
    const synced = s.server.map((x): Ev => ({ id: serial++, type: 'SYNC', name: x.name, rv: x.rv, site: { ...x } }))
    return {
      ...s,
      serial,
      outbox: [],
      fifo: [...s.fifo, ...deleted, ...synced],
      lastRv: s.rv,
      watch: { state: 'open' },
      log: pushLog(s.log, `410 Gone: resourceVersion ${s.lastRv} is too old. LIST again at ${s.rv} and replace the cache.`, 'warn'),
    }
  }
  return s
}

function EventChip({ ev }: { ev: Ev }) {
  return (
    <motion.li
      layoutId={`ct-ev-${ev.id}`}
      className={`ct-chip is-${ev.type.toLowerCase()}`}
      initial={{ opacity: 0, scale: 0.7 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6, filter: 'blur(3px)' }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
    >
      <b>{ev.type}</b> {ev.name} <small>rv {ev.rv}</small>
    </motion.li>
  )
}

/**
 * One controller end to end: the reflector lists and watches, the informer fills the cache and calls the event
 * handler, the handler queues keys, and a worker reconciles them. Lessons use it as <InformerPipeline />.
 */
export function InformerPipeline() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)
  const group = useId()

  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), TICK_MS)
    return () => window.clearInterval(t)
  }, [])

  const down = s.watch.state === 'down'
  const cached = (name: string) => s.cache.find((x) => x.name === name)
  const working = s.worker ? cached(s.worker.key) : undefined

  return (
    <LayoutGroup id={group}>
      <div className="dg ct ct-pipe">
        <div className="ct-pipe-grid">
          <section className="ct-panel ct-pipe-server is-server">
            <header className="ct-head">
              <span>API server</span>
              <small>rv {s.rv}</small>
            </header>
            <ul className="ct-rows">
              <AnimatePresence initial={false}>
                {s.server.map((x) => (
                  <motion.li key={x.name} layout="position" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 6 }} className="ct-row">
                    <span className="ct-row-name">{x.name}</span>
                    <span className="ct-row-meta">
                      gen {x.generation} · observed {x.observed}
                    </span>
                    <span className="ct-row-tools">
                      <button type="button" onClick={() => dispatch({ type: 'edit', name: x.name })} aria-label={`Edit ${x.name}'s spec`}>
                        edit
                      </button>
                      <button type="button" className="is-bad" onClick={() => dispatch({ type: 'delete', name: x.name })} aria-label={`Delete ${x.name}`}>
                        delete
                      </button>
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            <ol className="ct-chips ct-outbox" aria-label="Changes waiting to stream">
              <AnimatePresence>{s.outbox.map((ev) => <EventChip key={ev.id} ev={ev} />)}</AnimatePresence>
              {!s.outbox.length && <li className="ct-empty">watch stream idle</li>}
            </ol>
          </section>

          <section className={`ct-panel ct-pipe-reflector${down ? ' is-down' : ''}`}>
            <header className="ct-head">
              <span>Reflector → DeltaFIFO</span>
              <small>{down ? (s.watch.state === 'down' && s.watch.long ? 'disconnected · 6 min' : 'reconnecting') : `from rv ${s.lastRv}`}</small>
            </header>
            <ol className="ct-chips">
              <AnimatePresence>{s.fifo.map((ev) => <EventChip key={ev.id} ev={ev} />)}</AnimatePresence>
              {!s.fifo.length && <li className="ct-empty">no deltas waiting</li>}
            </ol>
          </section>

          <section className="ct-panel ct-pipe-cache is-controller">
            <header className="ct-head">
              <span>Informer cache</span>
              <small>{s.cache.length} objects</small>
            </header>
            <ul className="ct-rows">
              <AnimatePresence initial={false}>
                {s.cache.map((x) => {
                  const stale = s.server.find((y) => y.name === x.name)?.rv !== x.rv
                  return (
                    <motion.li key={x.name} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className={`ct-row${stale ? ' is-stale' : ''}`}>
                      <span className="ct-row-name">{x.name}</span>
                      <span className="ct-row-meta">
                        gen {x.generation} · rv {x.rv}
                      </span>
                      {stale && <span className="ct-tag is-warn">behind</span>}
                    </motion.li>
                  )
                })}
              </AnimatePresence>
              {!s.cache.length && <li className="ct-empty">empty</li>}
            </ul>
          </section>

          <section className="ct-panel ct-pipe-queue">
            <header className="ct-head">
              <span>Work queue</span>
              <small>keys, not events</small>
            </header>
            <ol className="ct-chips">
              <AnimatePresence>
                {s.queue.map((q) => (
                  <motion.li key={q.id} layoutId={`ct-key-${q.id}`} className="ct-chip is-key" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
                    web/{q.key}
                  </motion.li>
                ))}
              </AnimatePresence>
              {!s.queue.length && <li className="ct-empty">empty</li>}
            </ol>
          </section>

          <section className={`ct-panel ct-pipe-worker${s.worker ? ' is-busy' : ''}`}>
            <header className="ct-head">
              <span>Worker</span>
              <small>{s.reconciles} reconciles</small>
            </header>
            <div className="ct-worker">
              <AnimatePresence mode="popLayout">
                {s.worker ? (
                  <motion.div layout="position" key={`call-${s.worker.queuedAs}`} className="ct-call" exit={{ opacity: 0, scale: 0.9, filter: "blur(3px)" }}>
                    <span>Reconcile(</span>
                    <motion.div key={s.worker.queuedAs} layoutId={`ct-key-${s.worker.queuedAs}`} className="ct-chip is-key is-on" transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
                    web/{s.worker.key}
                    </motion.div>
                    <span>)</span>
                  </motion.div>
                ) : (
                  <motion.div key="idle" className="ct-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                    waiting for a key
                  </motion.div>
                )}
              </AnimatePresence>
              {s.worker && (
                <p className="ct-worker-step">
                  {s.worker.step === 'read'
                    ? `Get ${s.worker.key} from the cache`
                    : working
                      ? working.observed < working.generation
                        ? `want gen ${working.generation}, status says ${working.observed}`
                        : 'in sync'
                      : 'not in the cache'}
                </p>
              )}
            </div>
          </section>
        </div>

        <div className="dg-actions">
          <button type="button" onClick={() => dispatch({ type: 'create' })} disabled={s.server.length >= 5}>
            Create a Website
          </button>
          <button type="button" className="is-bad" onClick={() => dispatch({ type: 'drop', long: false })} disabled={down}>
            Drop the watch <small>a few seconds</small>
          </button>
          <button type="button" className="is-bad" onClick={() => dispatch({ type: 'drop', long: true })} disabled={down}>
            Drop the watch <small>6 minutes</small>
          </button>
          <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
            Reset
          </button>
        </div>
        <div className="ct-stats">
          <span>
            <b>{s.events}</b> events delivered
          </span>
          <span>
            <b>{s.reconciles}</b> reconciles run
          </span>
        </div>
        <Log lines={s.log} />
      </div>
    </LayoutGroup>
  )
}
