import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useRef, useState } from 'react'
import { useInterval } from '../workloads/ui'

export type Tone = 'blue' | 'green' | 'amber'

export interface Source {
  label: string
  sub?: string
}

export interface PodChip {
  id: string
  state: 'ready' | 'starting' | 'terminating'
}

export interface Lane {
  tone: Tone
  title: string
  sub: string
  pods: PodChip[]
  tags?: string[]
  stats?: string
  bad?: boolean
}

export interface Wire {
  from: number
  to: number
  /** 0 hides the wire, 1 draws it at full strength. */
  share: number
}

export interface Dot {
  id: number
  from: number
  to: number
  ok: boolean
  born: number
}

const DOT_MS = 850

/** Spawns one request every `ms` from `pick`, and forgets requests once their animation is over. */
export function useTraffic(pick: () => Omit<Dot, 'id' | 'born'> | null, ms: number) {
  const [dots, setDots] = useState<Dot[]>([])
  const next = useRef(0)
  useInterval(() => {
    const now = performance.now()
    const d = pick()
    setDots((ds) => [...ds.filter((x) => now - x.born < DOT_MS + 300), ...(d ? [{ ...d, id: next.current++, born: now }] : [])])
  }, ms)
  return dots
}

const center = (i: number, n: number) => ((i + 0.5) / n) * 100

/**
 * Requests flowing from one or two entry points into two versions of an app. Sources sit on the left, lanes of pods on
 * the right, and each request is a dot that turns red if the pod it reached failed it.
 */
export function TrafficStage({ sources, lanes, wires, dots }: { sources: Source[]; lanes: Lane[]; wires: Wire[]; dots: Dot[] }) {
  const reduced = useReducedMotion()
  return (
    <div className="ro-stage">
      <div className="ro-sources" style={{ gridTemplateRows: `repeat(${sources.length}, 1fr)` }}>
        {sources.map((s) => (
          <div key={s.label} className="ro-source">
            <span className="wl-mono">{s.label}</span>
            {s.sub && <span className="ro-sub">{s.sub}</span>}
          </div>
        ))}
      </div>

      <div className="ro-wires" aria-hidden>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {wires.map((w) => {
            const fy = center(w.from, sources.length)
            const ty = center(w.to, lanes.length)
            return (
              <motion.path
                key={`${w.from}-${w.to}`}
                d={`M0 ${fy} C50 ${fy} 50 ${ty} 100 ${ty}`}
                className={`ro-wire is-${lanes[w.to].tone}`}
                vectorEffect="non-scaling-stroke"
                initial={false}
                animate={{ opacity: w.share > 0 ? 0.35 + w.share * 0.65 : 0.08, strokeWidth: 1 + w.share * 3.5 }}
                transition={{ duration: 0.5 }}
              />
            )
          })}
        </svg>
        {!reduced &&
          dots.map((d) => (
            <motion.span
              key={d.id}
              className={`ro-dot is-${lanes[d.to].tone}${d.ok ? '' : ' is-error'}`}
              initial={{ left: '0%', top: `${center(d.from, sources.length)}%`, opacity: 0 }}
              animate={{ left: '100%', top: `${center(d.to, lanes.length)}%`, opacity: [0, 1, 1, 0] }}
              transition={{ duration: DOT_MS / 1000, ease: [0.45, 0, 0.55, 1], opacity: { times: [0, 0.12, 0.85, 1], duration: DOT_MS / 1000 } }}
            />
          ))}
      </div>

      <div className="ro-lanes" style={{ gridTemplateRows: `repeat(${lanes.length}, 1fr)` }}>
        {lanes.map((l) => (
          <section key={l.title} className={`ro-version is-${l.tone}${l.bad ? ' is-bad' : ''}${l.pods.length ? '' : ' is-empty'}`}>
            <header>
              <span className="wl-mono">{l.title}</span>
              <span className="ro-sub">{l.sub}</span>
              {l.tags?.map((t) => (
                <span key={t} className="wl-tag">
                  {t}
                </span>
              ))}
            </header>
            <div className="ro-chips">
              <AnimatePresence mode="popLayout" initial={false}>
                {l.pods.map((p) => (
                  <motion.span
                    layout
                    key={p.id}
                    className={`ro-chip is-${p.state}`}
                    initial={{ opacity: 0, scale: 0.4 }}
                    animate={{ opacity: p.state === 'terminating' ? 0.4 : 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.4 }}
                    transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    title={p.state}
                  />
                ))}
              </AnimatePresence>
              {!l.pods.length && <span className="ro-sub">0 pods</span>}
            </div>
            {l.stats && <span className="ro-stats">{l.stats}</span>}
          </section>
        ))}
      </div>
    </div>
  )
}

/** A few lines of live config, with the values that just changed lit up. */
export function LiveConfig({ lines }: { lines: { text: string; hot?: boolean }[] }) {
  return (
    <pre className="ro-config">
      {lines.map((l, i) => (
        <motion.span key={`${i}-${l.text}`} className={l.hot ? 'is-hot' : l.text.startsWith('#') ? 'is-comment' : undefined} initial={l.hot ? { opacity: 0.2 } : false} animate={{ opacity: 1 }}>
          {l.text}
        </motion.span>
      ))}
    </pre>
  )
}

export const pods = (prefix: string, n: number, state: PodChip['state'] = 'ready'): PodChip[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, state }))
