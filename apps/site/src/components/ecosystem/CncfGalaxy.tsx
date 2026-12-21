import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { AREAS, COUNTS, PROJECTS, type Level } from './cncfProjects'

const LEVELS: { id: Level; label: string }[] = [
  { id: 'graduated', label: 'Graduated' },
  { id: 'incubating', label: 'Incubating' },
  { id: 'sandbox', label: 'Sandbox' },
]
const TOTAL = COUNTS.graduated + COUNTS.incubating + COUNTS.sandbox

/**
 * A map of CNCF projects by maturity level and area. Filter it, and pick a project to see what it does.
 * Lessons use it as <CncfGalaxy />.
 */
export function CncfGalaxy() {
  const [level, setLevel] = useState<Level | 'all'>('all')
  const [area, setArea] = useState<string | null>(null)
  const [pick, setPick] = useState('Kubernetes')
  const shown = PROJECTS.filter((p) => (level === 'all' || p.level === level) && (!area || p.area === area))
  const picked = PROJECTS.find((p) => p.name === pick)!

  return (
    <div className="dg eco eco-galaxy">
      <div className="eco-funnel" role="group" aria-label="Projects by maturity level">
        {LEVELS.map((l) => (
          <button
            key={l.id}
            type="button"
            className={`eco-funnel-seg lvl-${l.id}${level === l.id ? ' is-on' : ''}`}
            style={{ flexGrow: COUNTS[l.id] }}
            aria-pressed={level === l.id}
            onClick={() => setLevel(level === l.id ? 'all' : l.id)}
          >
            <strong>{COUNTS[l.id]}</strong>
            <span>{l.label}</span>
          </button>
        ))}
      </div>
      <div className="eco-funnel-note">
        {TOTAL} CNCF projects. Tap a level to filter.{level === 'sandbox' && ' Below is a sample of the sandbox.'}
      </div>

      <div className="eco-areas" role="group" aria-label="Area">
        <button type="button" className={!area ? 'is-on' : undefined} onClick={() => setArea(null)}>
          every area
        </button>
        {AREAS.map((a) => (
          <button key={a} type="button" className={area === a ? 'is-on' : undefined} onClick={() => setArea(area === a ? null : a)}>
            {a}
          </button>
        ))}
      </div>

      <div className="eco-sky">
        <AnimatePresence initial={false} mode="popLayout">
          {shown.map((p) => (
            <motion.button
              key={p.name}
              layout
              type="button"
              className={`eco-star lvl-${p.level}${p.name === pick ? ' is-picked' : ''}`}
              onClick={() => setPick(p.name)}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ duration: 0.25 }}
            >
              <i aria-hidden />
              {p.name}
            </motion.button>
          ))}
        </AnimatePresence>
        {shown.length === 0 && <div className="eco-empty">No projects in this sample match.</div>}
      </div>

      <motion.div key={picked.name} className={`eco-panel eco-pick lvl-${picked.level}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
        <div className="eco-pick-head">
          <strong>{picked.name}</strong>
          <span className="eco-badge">{picked.level}</span>
          <span className="eco-pick-area">{picked.area}</span>
        </div>
        <p>{picked.what}</p>
      </motion.div>
    </div>
  )
}
