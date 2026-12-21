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
 * CNCF projects grouped by area, one constellation each, with brighter stars for more mature projects.
 * Filter by level, focus on an area, and pick a project to see what it does.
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
        {TOTAL} CNCF projects. Tap a level to filter, or an area to focus on it.{level !== 'graduated' && level !== 'incubating' && ' Sandbox projects below are a sample.'}
      </div>

      <div className={`eco-sky${area ? ' is-focused' : ''}`}>
        <AnimatePresence initial={false} mode="popLayout">
          {AREAS.filter((a) => !area || a === area).map((a) => {
            const stars = shown.filter((p) => p.area === a)
            if (stars.length === 0) return null
            return (
              <motion.section key={a} layout className="eco-const" aria-label={a} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <button type="button" className="eco-const-head" aria-pressed={area === a} onClick={() => setArea(area === a ? null : a)}>
                  <span>{a}</span>
                  <span className="eco-const-count">{area === a ? 'show every area' : stars.length}</span>
                </button>
                <div className="eco-const-stars">
                  {stars.map((p) => (
                    <motion.button
                      key={p.name}
                      layout
                      type="button"
                      className={`eco-star lvl-${p.level}${p.name === pick ? ' is-picked' : ''}`}
                      onClick={() => setPick(p.name)}
                      initial={{ opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.25 }}
                    >
                      <i aria-hidden />
                      {p.name}
                    </motion.button>
                  ))}
                </div>
              </motion.section>
            )
          })}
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
