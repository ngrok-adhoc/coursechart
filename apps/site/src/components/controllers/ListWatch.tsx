import { motion } from 'motion/react'
import { useEffect, useReducer } from 'react'
import { Log, type LogLine, pushLog } from './ui'

interface Change {
  rv: number
  /** True when the change matches this watch (a Website in namespace web). */
  mine: boolean
  /** How the client heard about it, if it did. */
  seen?: 'event' | 'bookmark' | 'replay' | 'list'
}
interface State {
  changes: Change[]
  connected: boolean
  bookmarks: boolean
  lastRv: number
  log: LogLine[]
  sinceBookmark: number
}
type Action = { type: 'tick' } | { type: 'toggle' } | { type: 'bookmarks' } | { type: 'reset' }

const TICK_MS = 1000
/** How many resourceVersions the API server can still replay: the stand-in for its few minutes of history. */
const KEEP = 10
const SHOWN = 24
const MINE = Array.from({ length: 24 }, (_, n) => n === 2 || n === 5 || n === 9)

function initial(): State {
  const changes: Change[] = Array.from({ length: SHOWN }, (_, n) => ({ rv: 500 + n, mine: MINE[n % MINE.length], seen: MINE[n % MINE.length] ? 'list' : undefined }))
  const head = 500 + SHOWN - 1
  return {
    changes,
    connected: true,
    bookmarks: false,
    lastRv: head,
    sinceBookmark: 0,
    log: [{ id: 0, text: `LIST returned the Websites at resourceVersion ${head}. WATCH from ${head}.`, tone: 'good' }],
  }
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial()
    case 'bookmarks':
      return { ...s, bookmarks: !s.bookmarks, log: pushLog(s.log, s.bookmarks ? 'Bookmarks off.' : 'Bookmarks on: allowWatchBookmarks=true on the next watch.') }
    case 'toggle': {
      if (s.connected) return { ...s, connected: false, log: pushLog(s.log, `Connection lost at resourceVersion ${s.lastRv}.`, 'bad') }
      const head = s.changes[s.changes.length - 1].rv
      const oldest = head - KEEP + 1
      if (s.lastRv + 1 >= oldest) {
        const missed = s.changes.filter((c) => c.rv > s.lastRv && c.mine).length
        return {
          ...s,
          connected: true,
          lastRv: head,
          changes: s.changes.map((c) => (c.rv > s.lastRv && c.mine ? { ...c, seen: 'replay' as const } : c)),
          log: pushLog(s.log, `WATCH from ${s.lastRv}: still in history. Replayed ${missed} missed change${missed === 1 ? '' : 's'}.`, 'good'),
        }
      }
      return {
        ...s,
        connected: true,
        lastRv: head,
        changes: s.changes.map((c) => (c.mine ? { ...c, seen: c.seen ?? ('list' as const) } : c)),
        log: pushLog(s.log, `WATCH from ${s.lastRv}: 410 Gone, that history is compacted. LIST again at ${head} and rebuild the cache.`, 'warn'),
      }
    }
    case 'tick': {
      const last = s.changes[s.changes.length - 1].rv
      const rv = last + 1
      const mine = MINE[(rv - 500) % MINE.length]
      let change: Change = { rv, mine }
      let { lastRv, log, sinceBookmark } = s
      sinceBookmark++
      if (s.connected) {
        if (mine) {
          change = { ...change, seen: 'event' }
          lastRv = rv
          sinceBookmark = 0
          log = pushLog(log, `MODIFIED Website at resourceVersion ${rv}.`)
        } else if (s.bookmarks && sinceBookmark >= 4) {
          change = { ...change, seen: 'bookmark' }
          lastRv = rv
          sinceBookmark = 0
          log = pushLog(log, `BOOKMARK at ${rv}: nothing of yours changed, but you are caught up to here.`)
        }
      }
      return { ...s, changes: [...s.changes, change].slice(-40), lastRv, log, sinceBookmark }
    }
  }
}

/**
 * A reflector's resourceVersion against the API server's limited history: resume after a short drop, relist after
 * a long one, and see how bookmarks keep a quiet watch fresh. Lessons use it as <ListWatch />.
 */
export function ListWatch() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)

  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), TICK_MS)
    return () => window.clearInterval(t)
  }, [])

  const head = s.changes[s.changes.length - 1].rv
  const oldest = head - KEEP + 1
  const shown = s.changes.slice(-SHOWN)
  const behind = s.lastRv + 1 < oldest
  const cursor = shown.findIndex((c) => c.rv === s.lastRv)

  return (
    <div className="dg ct ct-lw">
      <div className="ct-lw-head">
        <div>
          <span className="ct-lw-k">API server</span> resourceVersion <b>{head}</b>
        </div>
        <div className={behind ? 'is-bad' : undefined}>
          <span className="ct-lw-k">your watch</span> resourceVersion <b>{s.lastRv}</b>
          {!s.connected && <span className={`ct-tag ${behind ? 'is-bad' : 'is-warn'}`}>{behind ? 'too old to resume' : 'disconnected'}</span>}
        </div>
      </div>

      <div className="ct-lw-strip" role="img" aria-label={`History from ${shown[0].rv} to ${head}. The API server keeps ${oldest} onward. Your watch is at ${s.lastRv}.`}>
        <motion.div key={head} className="ct-lw-cells" initial={{ x: `${100 / SHOWN}%` }} animate={{ x: 0 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}>
          {shown.map((c, n) => (
            <span key={n} className={`ct-lw-cell${c.mine ? ' is-mine' : ''}${c.rv < oldest ? ' is-gone' : ''}${c.seen ? ` is-${c.seen}` : ''}`} />
          ))}
          {cursor >= 0 && (
            <span className={`ct-lw-cursor${behind ? ' is-bad' : ''}${s.connected ? '' : ' is-off'}`} aria-hidden="true" style={{ left: `${((cursor + 0.5) / SHOWN) * 100}%` }}>
              <i />
            </span>
          )}
        </motion.div>
        <span className="ct-lw-window" aria-hidden="true" style={{ left: `${((SHOWN - KEEP) / SHOWN) * 100}%`, width: `${(KEEP / SHOWN) * 100}%` }}>
          <span>kept history</span>
        </span>
        {cursor < 0 && <span className="ct-lw-offscreen">← your watch is further back</span>}
      </div>

      <div className="ct-legend">
        <span>
          <i className="ct-lw-cell is-mine is-event" /> a Website change you got
        </span>
        <span>
          <i className="ct-lw-cell" /> other objects
        </span>
        <span>
          <i className="ct-lw-cell is-bookmark" /> bookmark
        </span>
        <span>
          <i className="ct-lw-cell is-mine is-gone" /> compacted
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" className={s.connected ? 'is-bad' : undefined} onClick={() => dispatch({ type: 'toggle' })}>
          {s.connected ? 'Disconnect' : 'Reconnect'}
        </button>
        <button type="button" onClick={() => dispatch({ type: 'bookmarks' })} aria-pressed={s.bookmarks}>
          Bookmarks <small>{s.bookmarks ? 'on' : 'off'}</small>
        </button>
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>
      <Log lines={s.log} />
    </div>
  )
}
