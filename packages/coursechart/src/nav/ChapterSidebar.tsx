import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type CSSProperties } from 'react'
import { useCompact } from '../compact'
import { useCoursechart } from '../context'
import { Legend } from '../map/Legend'
import type { Space, Topic } from '../types'
import { monogram, spaceProgress } from './outline'

interface ChapterSidebarProps {
  /** The space on screen, whose topics the expanded sidebar lists. */
  current: Space
  selected?: Topic
  /** localStorage key that remembers whether the sidebar is expanded. */
  storageKey: string
}

/**
 * A rail of every space that expands into a chapter list, with the current space's topics in path order.
 * On phones it is a button with the current space's name that opens the list as a drawer over the map.
 */
export function ChapterSidebar({ current, selected, storageKey }: ChapterSidebarProps) {
  const { course, stateOf, go: navigate } = useCoursechart()
  const compact = useCompact()
  const [pinned, setPinned] = useState(() => localStorage.getItem(storageKey) === 'open')
  const [drawer, setDrawer] = useState(false)
  const open = compact ? drawer : pinned
  const toggle = () => {
    if (compact) return setDrawer(!drawer)
    localStorage.setItem(storageKey, pinned ? 'closed' : 'open')
    setPinned(!pinned)
  }
  // The drawer covers the map, so it closes once the learner picks where to go.
  const go = (to: string) => {
    setDrawer(false)
    navigate(to)
  }

  useEffect(() => {
    if (!compact || !drawer) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setDrawer(false)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [compact, drawer])

  return (
    <>
      <AnimatePresence>
        {compact && drawer && (
          <motion.div className="cc-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
        )}
      </AnimatePresence>
      <nav className={`cc-sidebar${open ? ' is-open' : ''}`} aria-label="Chapters">
        <button type="button" className="cc-sidebar-toggle" aria-expanded={open} onClick={toggle} title={open ? 'Collapse chapters' : 'Expand chapters'}>
          <svg viewBox="0 0 16 16" aria-hidden>
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
          <span className="cc-sidebar-label">Chapters</span>
          <span className="cc-sidebar-current">{current.title}</span>
        </button>
        <ul className="cc-chapters">
          {course.spaces.map((space) => {
            const { ordered, done, total } = spaceProgress(space, stateOf)
            const active = space.id === current.id
            return (
              <li key={space.id} className={`cc-chapter${active ? ' is-active' : ''}`} style={space.accent ? ({ '--cc-space-accent': space.accent } as CSSProperties) : undefined}>
                <button type="button" className="cc-chapter-head" aria-current={active ? 'page' : undefined} title={open ? undefined : `${space.title} · ${done}/${total}`} onClick={() => go(space.id)}>
                  <ProgressOrb done={done} total={total} mark={monogram(space.title)} />
                  <span className="cc-chapter-text">
                    <span className="cc-chapter-title">{space.title}</span>
                    <span className="cc-chapter-meta">
                      {done}/{total} topics
                    </span>
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {open && active && (
                    <motion.ol
                      className="cc-outline"
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {ordered.map((topic) => (
                        <li key={topic.id}>
                          <button
                            type="button"
                            className={`cc-outline-topic cc-outline-topic--${stateOf(topic)}${topic.optional ? ' is-optional' : ''}${selected?.id === topic.id ? ' is-selected' : ''}`}
                            onClick={() => go(topic.id)}
                          >
                            <span className="cc-outline-dot" aria-hidden />
                            <span className="cc-outline-title">{topic.title}</span>
                            {topic.optional && <small>opt</small>}
                          </button>
                        </li>
                      ))}
                    </motion.ol>
                  )}
                </AnimatePresence>
              </li>
            )
          })}
        </ul>
        <button type="button" className="cc-sidebar-all" onClick={() => go('')} title="All courses">
          <svg viewBox="0 0 16 16" aria-hidden>
            <rect x="2" y="2" width="5" height="5" rx="1.2" />
            <rect x="9" y="2" width="5" height="5" rx="1.2" />
            <rect x="2" y="9" width="5" height="5" rx="1.2" />
            <rect x="9" y="9" width="5" height="5" rx="1.2" />
          </svg>
          <span className="cc-sidebar-label">All courses</span>
        </button>
        <Legend className="cc-sidebar-legend" />
      </nav>
    </>
  )
}

const R = 17
const C = 2 * Math.PI * R

/** A space's mark inside a ring that fills as its topics are completed. */
export function ProgressOrb({ done, total, mark }: { done: number; total: number; mark: string }) {
  return (
    <span className={`cc-orb${total > 0 && done === total ? ' is-complete' : ''}`} aria-hidden>
      <svg viewBox="0 0 40 40">
        <circle className="cc-orb-track" cx="20" cy="20" r={R} />
        <circle className="cc-orb-fill" cx="20" cy="20" r={R} strokeDasharray={`${(C * done) / Math.max(total, 1)} ${C}`} />
      </svg>
      <span className="cc-orb-mark">{mark}</span>
    </span>
  )
}
