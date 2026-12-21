import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useEffect, useId, useReducer } from 'react'
import { Log, type LogLine, pushLog } from './ui'

const KEYS = ['shop', 'blog', 'docs'] as const
type Key = (typeof KEYS)[number]

interface Slot {
  key: Key
  left: number
  id: number
}
interface Backoff {
  key: Key
  left: number
  total: number
  delay: string
  id: number
}
interface State {
  tick: number
  serial: number
  queue: { key: Key; id: number }[]
  workers: (Slot | null)[]
  dirty: { key: Key; id: number }[]
  backoff: Backoff[]
  failures: Partial<Record<Key, number>>
  failing: Key[]
  adds: number
  merged: number
  runs: number
  log: LogLine[]
}
type Action = { type: 'tick' } | { type: 'add'; key: Key; times?: number } | { type: 'fail'; key: Key } | { type: 'workers'; n: number } | { type: 'reset' }

const TICK_MS = 650
const WORK_TICKS = 3
const BASE_MS = 5

function initial(workers = 1): State {
  return {
    tick: 0,
    serial: 1,
    queue: [],
    workers: Array.from({ length: workers }, () => null),
    dirty: [],
    backoff: [],
    failures: {},
    failing: [],
    adds: 0,
    merged: 0,
    runs: 0,
    log: [{ id: 0, text: 'Queue empty. Send an event for a key.' }],
  }
}

const busy = (s: State, key: Key) => s.workers.some((w) => w?.key === key)

/** Add(key): the queue's three rules in one place. */
function add(s: State, key: Key, why: string): State {
  s = { ...s, adds: s.adds + 1 }
  if (s.queue.some((q) => q.key === key) || s.dirty.some((d) => d.key === key)) {
    return { ...s, merged: s.merged + 1, log: pushLog(s.log, `${why} ${key} is already waiting, so nothing new is queued.`, 'warn') }
  }
  if (busy(s, key)) {
    return { ...s, serial: s.serial + 1, dirty: [...s.dirty, { key, id: s.serial }], log: pushLog(s.log, `${why} ${key} is being processed, so it's marked dirty to run again after.`, 'warn') }
  }
  return { ...s, serial: s.serial + 1, queue: [...s.queue, { key, id: s.serial }], log: pushLog(s.log, `${why} ${key} added to the queue.`) }
}

function delayLabel(n: number) {
  const ms = BASE_MS * 2 ** (n - 1)
  return ms >= 1000 ? `${ms / 1000}s` : `${ms}ms`
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial(s.workers.length)
    case 'workers': {
      const n = Math.max(1, Math.min(3, a.n))
      const workers = n > s.workers.length ? [...s.workers, ...Array.from({ length: n - s.workers.length }, () => null)] : s.workers.slice(0, n)
      // A worker that goes away hands its key back to the queue.
      const dropped = s.workers.slice(n).filter((w): w is Slot => !!w)
      return { ...s, workers, queue: [...dropped.map((w) => ({ key: w.key, id: w.id })), ...s.queue] }
    }
    case 'fail': {
      const on = s.failing.includes(a.key)
      return {
        ...s,
        failing: on ? s.failing.filter((k) => k !== a.key) : [...s.failing, a.key],
        log: pushLog(s.log, on ? `${a.key}'s reconcile works again.` : `${a.key}'s reconcile now returns an error.`, on ? 'good' : 'bad'),
      }
    }
    case 'add': {
      let next = s
      for (let i = 0; i < (a.times ?? 1); i++) next = add(next, a.key, 'Event:')
      return next
    }
    case 'tick':
      return tick(s)
  }
}

function tick(s0: State): State {
  let s: State = { ...s0, tick: s0.tick + 1 }

  // Rate-limited retries come back once their delay is over.
  const ready = s.backoff.filter((b) => b.left <= 1)
  s = { ...s, backoff: s.backoff.filter((b) => b.left > 1).map((b) => ({ ...b, left: b.left - 1 })) }
  for (const b of ready) s = add(s, b.key, 'Backoff over:')

  // Workers finish, then call Done (and Forget or AddRateLimited).
  const workers = [...s.workers]
  for (let i = 0; i < workers.length; i++) {
    const w = workers[i]
    if (!w) continue
    if (w.left > 1) {
      workers[i] = { ...w, left: w.left - 1 }
      continue
    }
    workers[i] = null
    s = { ...s, workers, runs: s.runs + 1 }
    if (s.failing.includes(w.key)) {
      const n = (s.failures[w.key] ?? 0) + 1
      const total = Math.min(1 + n, 7)
      s = {
        ...s,
        failures: { ...s.failures, [w.key]: n },
        serial: s.serial + 1,
        backoff: [...s.backoff, { key: w.key, left: total, total, delay: delayLabel(n), id: s.serial }],
        log: pushLog(s.log, `${w.key} failed (${n}). AddRateLimited: retry in ${delayLabel(n)}.`, 'bad'),
      }
    } else {
      const had = s.failures[w.key]
      const failures = { ...s.failures }
      delete failures[w.key]
      s = { ...s, failures, log: pushLog(s.log, had ? `${w.key} succeeded. Forget resets its backoff.` : `${w.key} reconciled. Done.`, 'good') }
    }
    const dirty = s.dirty.find((d) => d.key === w.key)
    if (dirty) s = { ...s, dirty: s.dirty.filter((d) => d !== dirty), queue: [...s.queue, dirty], log: pushLog(s.log, `${w.key} changed while it ran, so Done puts it back in the queue.`, 'warn') }
  }

  // Idle workers take the next key. A key never runs on two workers at once.
  for (let i = 0; i < s.workers.length; i++) {
    if (s.workers[i] || !s.queue.length) continue
    const [head, ...rest] = s.queue
    const next = [...s.workers]
    next[i] = { key: head.key, left: WORK_TICKS, id: head.id }
    s = { ...s, queue: rest, workers: next }
  }
  return s
}

const spring = { type: 'spring', stiffness: 260, damping: 28 } as const

function KeyChip({ id, k, extra }: { id: number; k: Key; extra?: string }) {
  return (
    <motion.li layoutId={`ct-wq-${id}`} className={`ct-chip is-key ct-wq-${k}`} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring}>
      {k}
      {extra && <small>{extra}</small>}
    </motion.li>
  )
}

/**
 * The client-go work queue: duplicate keys collapse, a key never runs twice at once, and failures retry with
 * exponential backoff. Lessons use it as <WorkQueue />.
 */
export function WorkQueue() {
  const [s, dispatch] = useReducer(reduce, undefined, () => initial())
  const group = useId()

  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), TICK_MS)
    return () => window.clearInterval(t)
  }, [])

  return (
    <LayoutGroup id={group}>
      <div className="dg ct ct-wq">
        <div className="ct-wq-sources">
          {KEYS.map((k) => (
            <div key={k} className={`ct-wq-source ct-wq-${k}`}>
              <span className="ct-wq-name">web/{k}</span>
              <span className="ct-wq-buttons">
                <button type="button" className="ct-mini" onClick={() => dispatch({ type: 'add', key: k })}>
                  event
                </button>
                <button type="button" className="ct-mini" onClick={() => dispatch({ type: 'add', key: k, times: 5 })}>
                  5 events
                </button>
                <button type="button" className={`ct-mini${s.failing.includes(k) ? ' is-bad is-on' : ''}`} aria-pressed={s.failing.includes(k)} onClick={() => dispatch({ type: 'fail', key: k })}>
                  {s.failing.includes(k) ? 'failing' : 'fail'}
                </button>
              </span>
            </div>
          ))}
        </div>

        <div className="ct-wq-lanes">
          <section className="ct-panel ct-wq-queue">
            <header className="ct-head">
              <span>Queue</span>
              <small>first in, first out</small>
            </header>
            <ol className="ct-chips">
              <AnimatePresence>{s.queue.map((q) => <KeyChip key={q.id} id={q.id} k={q.key} />)}</AnimatePresence>
            </ol>
          </section>

          <section className="ct-panel ct-wq-workers">
            <header className="ct-head">
              <span>Workers</span>
              <span className="ct-wq-count">
                <button type="button" className="ct-mini" aria-label="Fewer workers" disabled={s.workers.length <= 1} onClick={() => dispatch({ type: 'workers', n: s.workers.length - 1 })}>
                  −
                </button>
                <output>{s.workers.length}</output>
                <button type="button" className="ct-mini" aria-label="More workers" disabled={s.workers.length >= 3} onClick={() => dispatch({ type: 'workers', n: s.workers.length + 1 })}>
                  +
                </button>
              </span>
            </header>
            <ul className="ct-wq-slots">
              {s.workers.map((w, i) => (
                <li key={i} className={`ct-wq-slot${w ? ' is-busy' : ''}`}>
                  <span className="ct-wq-label">#{i + 1}</span>
                  <ol className="ct-chips">
                    <AnimatePresence>{w && <KeyChip key={w.id} id={w.id} k={w.key} />}</AnimatePresence>
                  </ol>
                  {w && (
                    <span className="ct-wq-bar" aria-hidden="true">
                      <motion.i key={w.id} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: (WORK_TICKS * TICK_MS) / 1000, ease: 'linear' }} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="ct-panel ct-wq-dirty">
            <header className="ct-head">
              <span>Dirty</span>
              <small>changed while running</small>
            </header>
            <ol className="ct-chips">
              <AnimatePresence>{s.dirty.map((d) => <KeyChip key={d.id} id={d.id} k={d.key} />)}</AnimatePresence>
            </ol>
          </section>

          <section className="ct-panel ct-wq-backoff">
            <header className="ct-head">
              <span>Waiting to retry</span>
              <small>5ms × 2ⁿ, shown slowed down</small>
            </header>
            <ol className="ct-chips">
              <AnimatePresence>
                {s.backoff.map((b) => (
                  <motion.li key={b.id} layoutId={`ct-wq-${b.id}`} className={`ct-chip is-key is-wait ct-wq-${b.key}`} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={spring}>
                    {b.key}
                    <small>{b.delay}</small>
                    <span className="ct-wq-timer" aria-hidden="true">
                      <motion.i key={`${b.id}-${b.left}`} initial={{ scaleX: b.left / b.total }} animate={{ scaleX: (b.left - 1) / b.total }} transition={{ duration: TICK_MS / 1000, ease: 'linear' }} />
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ol>
          </section>
        </div>

        <div className="ct-stats">
          <span>
            <b>{s.adds}</b> Add() calls
          </span>
          <span>
            <b>{s.merged}</b> merged into a waiting key
          </span>
          <span>
            <b>{s.runs}</b> reconciles run
          </span>
          <button type="button" className="ct-mini ct-reset" onClick={() => dispatch({ type: 'reset' })}>
            Reset
          </button>
        </div>
        <Log lines={s.log} />
      </div>
    </LayoutGroup>
  )
}
