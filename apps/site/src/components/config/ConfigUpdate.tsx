import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

const LEVELS = ['info', 'debug', 'warn', 'error']
const SYNC = 60
/** Simulated seconds per real second. */
const SPEED = 10
const WATCH_DELAY = 1
const START = 4

interface Sim {
  t: number
  version: number
  api: string
  cache: string
  cacheAt: number | null
  volume: string
  dir: string
  swapAt: number | null
  env: string
  subPath: string
  nextSync: number
  restartAt: number | null
  immutable: boolean
  note: string
}

const stamp = (t: number) => {
  const s = 17 + t
  return `..2026_12_21_10_${String(4 + Math.floor(s / 60)).padStart(2, '0')}_${String(s % 60).padStart(2, '0')}.${(48213 + t * 37) % 100000}`
}

function initial(): Sim {
  return {
    t: 0,
    version: 0,
    api: LEVELS[0],
    cache: LEVELS[0],
    cacheAt: null,
    volume: LEVELS[0],
    dir: stamp(0),
    swapAt: null,
    env: LEVELS[0],
    subPath: LEVELS[0],
    nextSync: 23,
    restartAt: null,
    immutable: false,
    note: 'The pod started with log level info. Edit the ConfigMap and watch each consumer.',
  }
}

function tick(s: Sim): Sim {
  const t = s.t + 1
  let next = { ...s, t }
  if (s.cacheAt !== null && t >= s.cacheAt) next = { ...next, cache: s.api, cacheAt: null, note: 'The watch delivered the change to the kubelet’s cache. The pod hasn’t seen it yet.' }
  if (t >= s.nextSync) {
    next = { ...next, nextSync: t + SYNC }
    if (next.volume !== next.cache) next = { ...next, volume: next.cache, dir: stamp(t), swapAt: t, note: 'Periodic sync: the kubelet wrote a fresh timestamped directory and swapped the ..data link in one step. The file changed.' }
  }
  if (s.restartAt !== null && t >= s.restartAt) {
    next = { ...next, restartAt: null, env: next.api, subPath: next.api, volume: next.api, cache: next.api, cacheAt: null, dir: next.volume === next.api ? next.dir : stamp(t), note: 'The new pod read everything fresh at start: env, subPath and volume all agree again.' }
  }
  return next
}

/**
 * One ConfigMap consumed three ways by one pod: as an env var, as a mounted volume, and as a subPath file.
 * Edit it and watch the change reach the kubelet's cache, then the volume on the next sync, while env and
 * subPath stay stale until the pod restarts. Lessons use it as <ConfigUpdate />.
 */
export function ConfigUpdate() {
  const [sim, setSim] = useState(initial)
  const [playing, setPlaying] = useState(true)
  const visible = useRef(true)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => (visible.current = e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => visible.current && setSim(tick), 1000 / SPEED)
    return () => window.clearInterval(id)
  }, [playing])

  const restarting = sim.restartAt !== null
  function edit() {
    setSim((s) => {
      if (s.immutable) return { ...s, note: 'Rejected: data: Forbidden: field is immutable when `immutable` is set. Create app-config-v2 and point the pod at it instead.' }
      const api = LEVELS[(LEVELS.indexOf(s.api) + 1) % LEVELS.length]
      return { ...s, api, version: s.version + 1, cacheAt: s.t + WATCH_DELAY, note: `You set LOG_LEVEL to ${api}. The API server stored it right away.` }
    })
  }
  const restart = () => setSim((s) => ({ ...s, restartAt: s.t + START, note: 'kubectl rollout restart: a new pod replaces the old one.' }))
  const toggleImmutable = () => setSim((s) => ({ ...s, immutable: !s.immutable, note: s.immutable ? 'A real ConfigMap can never go back to mutable: you would delete and recreate it. Here you can, to keep playing.' : 'immutable: true. The kubelet stops watching it, and the API server rejects any change to data.' }))

  const fresh = (v: string) => v === sim.api
  const left = Math.max(0, sim.nextSync - sim.t)

  const consumers = [
    { id: 'env', label: 'env', where: '$LOG_LEVEL', value: sim.env, how: 'read once when the container starts' },
    { id: 'vol', label: 'volume', where: '/etc/app/LOG_LEVEL', value: sim.volume, how: 'refreshed by the kubelet on its sync' },
    { id: 'sub', label: 'subPath', where: '/etc/app.conf', value: sim.subPath, how: 'a bind of one file: never refreshed' },
  ]

  return (
    <div className="dg cs cs-update" ref={ref}>
      <div className="cs-bar">
        <div className="dg-actions">
          <button type="button" onClick={edit} disabled={restarting}>
            Edit ConfigMap <small>LOG_LEVEL → {LEVELS[(LEVELS.indexOf(sim.api) + 1) % LEVELS.length]}</small>
          </button>
          <button type="button" onClick={restart} disabled={restarting}>
            Restart pod
          </button>
        </div>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={sim.immutable} onChange={toggleImmutable} /> immutable: true
        </label>
      </div>

      <div className="cs-pipe">
        <div className={`cs-box is-api${sim.immutable ? ' is-locked' : ''}`}>
          <div className="cs-caption">ConfigMap app-config</div>
          <pre>
            <code>
              <span className="cs-key">data:</span>
              {'\n  '}
              <span className="cs-key">LOG_LEVEL:</span>{' '}
              <motion.span key={sim.api} className="cs-val" initial={{ backgroundColor: 'rgba(142,230,196,0.45)' }} animate={{ backgroundColor: 'rgba(142,230,196,0)' }} transition={{ duration: 1.2 }}>
                {sim.api}
              </motion.span>
              {sim.immutable && (
                <>
                  {'\n'}
                  <span className="cs-key">immutable:</span> <span className="cs-val">true</span>
                </>
              )}
            </code>
          </pre>
          <small className="cs-muted">resourceVersion bumps on every edit</small>
        </div>

        <div className="cs-link" aria-hidden>
          <span>watch</span>
          {sim.cacheAt !== null && <motion.i className="cs-spark" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 0] }} transition={{ duration: 0.4, repeat: Infinity }} />}
        </div>

        <div className="cs-box is-kubelet">
          <div className="cs-caption">kubelet on node-a</div>
          <div className="cs-cache">
            cache <b className={fresh(sim.cache) ? 'cs-good' : 'cs-warn'}>{sim.cache}</b>
          </div>
          <div className="cs-sync" title="The kubelet re-syncs each pod about once a minute by default">
            <span>next pod sync</span>
            <span className="cs-meter">
              <i style={{ width: `${((SYNC - left) / SYNC) * 100}%` }} />
            </span>
            <b>{sim.immutable ? '—' : `${left}s`}</b>
          </div>
        </div>

        <div className="cs-link" aria-hidden>
          <span>sync</span>
          {sim.swapAt !== null && sim.t - sim.swapAt < 4 && <motion.i className="cs-spark" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 0] }} transition={{ duration: 0.4 }} />}
        </div>

        <div className={`cs-box is-pod${restarting ? ' is-restarting' : ''}`}>
          <div className="cs-caption">pod web · container app</div>
          <ul className="cs-consumers">
            {consumers.map((c) => (
              <li key={c.id} className={fresh(c.value) ? 'is-fresh' : 'is-stale'}>
                <span className="cs-tag">{c.label}</span>
                <code>{c.where}</code>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.b key={c.value} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
                    {c.value}
                  </motion.b>
                </AnimatePresence>
                <small>{fresh(c.value) ? c.how : `stale · ${c.how}`}</small>
              </li>
            ))}
          </ul>
          <pre className="cs-tree">
            <code>
              {'/etc/app/\n'}
              {'  LOG_LEVEL → ..data/LOG_LEVEL\n'}
              {'  ..data → '}
              <motion.span key={sim.dir} className="cs-val" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                {sim.dir}
              </motion.span>
            </code>
          </pre>
          {restarting && <div className="cs-overlay">Starting new pod…</div>}
        </div>
      </div>

      <div className="cs-bar">
        <p className="dg-note" aria-live="polite">
          {sim.note}
        </p>
        <div className="dg-actions">
          <button type="button" className="is-quiet" onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="is-quiet" onClick={() => setSim(initial())}>
            Reset
          </button>
        </div>
      </div>
      <small className="cs-muted">Time runs 10× faster than real. A real kubelet syncs each pod about once a minute, plus jitter.</small>
    </div>
  )
}
