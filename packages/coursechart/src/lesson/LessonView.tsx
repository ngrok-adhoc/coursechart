import { motion } from 'motion/react'
import type { MDXContent } from 'mdx/types'
import { useEffect, useState } from 'react'
import { useCoursechart } from '../context'
import type { MDXComponents, Topic } from '../types'
import { Term } from './Term'

interface LessonViewProps {
  topic: Topic
  components?: MDXComponents
  onToggleComplete: () => void
  onClose: () => void
}

const open = [0.16, 1, 0.3, 1] as const

/** A topic's lesson. It opens out of the node at the centre of the screen, over the dimmed map. */
export function LessonView({ topic, components, onToggleComplete, onClose }: LessonViewProps) {
  const { course, stateOf, topic: find, go } = useCoursechart()
  const [Content, setContent] = useState<MDXContent | null>(null)
  const state = stateOf(topic)
  const space = course.spaces.find((s) => s.id === topic.space)!

  useEffect(() => {
    let live = true
    setContent(null)
    topic.load().then((module) => live && setContent(() => module.default))
    return () => {
      live = false
    }
  }, [topic])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onClose])

  const missing = topic.requires.map((id) => find(id)!).filter((t) => stateOf(t) !== 'completed')
  const next = space.topics.filter((t) => t.requires.includes(topic.id))

  return (
    <motion.div
      className="cc-lesson-layer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.5 } }}
      exit={{ opacity: 0, transition: { duration: 0.35, delay: 0.05 } }}
      onClick={onClose}
    >
      <motion.div
        className="cc-lesson-pulse"
        aria-hidden
        initial={{ scale: 0.2, opacity: 0.9 }}
        animate={{ scale: 9, opacity: 0 }}
        transition={{ duration: 1.1, ease: open }}
      />
      <motion.article
        className="cc-card"
        role="dialog"
        aria-modal="true"
        aria-label={topic.title}
        onClick={(event) => event.stopPropagation()}
        // Fade rather than blur: an animated filter re-renders the whole card every frame.
        initial={{ clipPath: 'circle(0% at 50% 50%)', scale: 0.9, opacity: 0.4 }}
        animate={{ clipPath: 'circle(150% at 50% 50%)', scale: 1, opacity: 1 }}
        exit={{ clipPath: 'circle(0% at 50% 50%)', scale: 0.94, opacity: 0.4, transition: { duration: 0.35, ease: [0.7, 0, 0.84, 0] } }}
        transition={{ duration: 0.75, ease: open, delay: 0.1 }}
      >
        <header className="cc-card-header">
          <div className="cc-eyebrow">
            {space.title}
            {topic.optional && <span className="cc-chip">Optional</span>}
            <span className={`cc-chip cc-chip--${state}`}>{state}</span>
          </div>
          <h2>{topic.title}</h2>
          {topic.summary && <p className="cc-summary">{topic.summary}</p>}
          <button type="button" className="cc-close" onClick={onClose} aria-label="Close lesson">
            ×
          </button>
        </header>
        {missing.length > 0 && (
          <div className="cc-requires">
            Unlocks after{' '}
            {missing.map((t, i) => (
              <span key={t.id}>
                {i > 0 && ', '}
                <a href={`#/${t.id}`} onClick={(e) => (e.preventDefault(), go(t.id))}>
                  {t.title}
                </a>
              </span>
            ))}
          </div>
        )}
        <div className="cc-lesson">
          {Content ? (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.35 }}>
              <Content components={{ Term, ...components }} />
            </motion.div>
          ) : (
            <div className="cc-skeleton" />
          )}
        </div>
        <footer className="cc-card-footer">
          <div className="cc-links">
            {next.length > 0 && <span>Next</span>}
            {next.map((t) => (
              <button key={t.id} type="button" className="cc-link" onClick={() => go(t.id)}>
                {t.title}
                {t.optional && <small>optional</small>}
              </button>
            ))}
          </div>
          <button type="button" className={`cc-complete${state === 'completed' ? ' is-done' : ''}`} disabled={state === 'locked'} onClick={onToggleComplete}>
            {state === 'completed' ? 'Completed ✓' : state === 'locked' ? 'Locked' : 'Mark complete'}
          </button>
        </footer>
      </motion.article>
    </motion.div>
  )
}
