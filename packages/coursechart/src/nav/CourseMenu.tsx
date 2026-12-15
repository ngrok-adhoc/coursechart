import { motion } from 'motion/react'
import { useEffect, type CSSProperties } from 'react'
import { useCoursechart } from '../context'
import { ProgressOrb } from './ChapterSidebar'
import { monogram, spaceProgress } from './outline'

interface CourseMenuProps {
  /** The space the learner was last in, highlighted and offered as "Resume". */
  lastSpaceId?: string
  onClose?: () => void
}

const ease = [0.16, 1, 0.3, 1] as const

/** The menu of every space in the course, as cards with progress and the next topic to open. */
export function CourseMenu({ lastSpaceId, onClose }: CourseMenuProps) {
  const { course, stateOf, go } = useCoursechart()

  useEffect(() => {
    if (!onClose) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const totals = course.spaces.reduce(
    (sum, space) => {
      const p = spaceProgress(space, stateOf)
      return { done: sum.done + p.done, total: sum.total + p.total }
    },
    { done: 0, total: 0 },
  )

  return (
    <motion.div
      className="cc-menu"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.4 } }}
      exit={{ opacity: 0, transition: { duration: 0.3 } }}
    >
      <div className="cc-menu-inner">
        <motion.header className="cc-menu-header" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }}>
          <div className="cc-eyebrow">Select a course</div>
          <h1>{course.title}</h1>
          <div className="cc-menu-stats">
            <span>
              {course.spaces.length} {course.spaces.length === 1 ? 'course' : 'courses'}
            </span>
            <span>
              {totals.done}/{totals.total} topics complete
            </span>
          </div>
          {onClose && (
            <button type="button" className="cc-close" onClick={onClose} aria-label="Close menu">
              ×
            </button>
          )}
        </motion.header>
        <ul className="cc-menu-grid">
          {course.spaces.map((space, i) => {
            const { done, total, next } = spaceProgress(space, stateOf)
            const last = space.id === lastSpaceId
            const status = total > 0 && done === total ? 'Complete' : done > 0 ? 'In progress' : 'Not started'
            return (
              <motion.li
                key={space.id}
                style={space.accent ? ({ '--cc-space-accent': space.accent } as CSSProperties) : undefined}
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease, delay: 0.08 + i * 0.06 }}
              >
                <button type="button" className={`cc-course-card${last ? ' is-last' : ''}`} onClick={() => go(space.id)}>
                  <span className="cc-course-top">
                    <ProgressOrb done={done} total={total} mark={monogram(space.title)} />
                    <span className="cc-course-status">{last ? 'Resume' : status}</span>
                  </span>
                  <span className="cc-course-title">{space.title}</span>
                  {space.tagline && <span className="cc-course-tagline">{space.tagline}</span>}
                  <span className="cc-course-bar" aria-hidden>
                    <span style={{ width: `${(100 * done) / Math.max(total, 1)}%` }} />
                  </span>
                  <span className="cc-course-foot">
                    <span>
                      {done}/{total} topics
                    </span>
                    {next && <span className="cc-course-next">Next: {next.title}</span>}
                  </span>
                </button>
              </motion.li>
            )
          })}
        </ul>
      </div>
    </motion.div>
  )
}
