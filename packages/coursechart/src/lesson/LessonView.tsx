import { animate, motion, useScroll, useSpring } from 'motion/react'
import type { MDXContent } from 'mdx/types'
import { useEffect, useRef, useState } from 'react'
import { useCoursechart } from '../context'
import { homeName, homeOf } from '../chapters'
import type { Chapter, MDXComponents, Topic } from '../types'
import { CodeBlock } from './CodeBlock'
import { Figure } from './Figure'
import { Term } from './Term'

interface LessonViewProps {
  topic: Topic
  /** The chapter on screen. When it is a route through this topic, the lesson ends with a Next step button. */
  chapter: Chapter
  components?: MDXComponents
  /** Marks a topic complete, or back to not complete: this one, or one it builds on that the learner already knows. */
  onToggleComplete: (id: string) => void
  onClose: () => void
}

const open = [0.16, 1, 0.3, 1] as const

/** Lessons with at least this many sections or minutes get the wide layout with a section rail. */
const LONG_SECTIONS = 2
const LONG_MINUTES = 3

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, '')

/**
 * A topic's lesson. It opens out of the node at the centre of the screen, over the dimmed map.
 * Short lessons stay a compact card; long ones widen into a reading view with a section rail,
 * reading progress and sources.
 */
export function LessonView({ topic, chapter, components, onToggleComplete, onClose }: LessonViewProps) {
  const { course, stateOf, topic: find, go } = useCoursechart()
  const [Content, setContent] = useState<MDXContent | null>(null)
  const state = stateOf(topic)
  const space = course.spaces.find((s) => s.id === topic.space)!
  const long = topic.sections.length >= LONG_SECTIONS || topic.minutes >= LONG_MINUTES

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

  // The rail follows the section being read: the last `##` heading above the top third of the view.
  const scroller = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!Content || !el || !long) return
    const onScroll = () => {
      const headings = [...body.current!.querySelectorAll('h2')]
      const line = el.getBoundingClientRect().top + el.clientHeight / 3
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 2
      const above = headings.filter((h) => h.getBoundingClientRect().top <= line).length
      setActive(atEnd ? headings.length - 1 : Math.max(0, above - 1))
    }
    onScroll()
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [Content, long])
  const jump = (index: number) => {
    const el = scroller.current
    const heading = body.current?.querySelectorAll('h2')[index]
    if (!el || !heading) return
    const top = el.scrollTop + heading.getBoundingClientRect().top - el.getBoundingClientRect().top - 24
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) el.scrollTop = top
    else animate(el.scrollTop, top, { duration: 0.7, ease: open, onUpdate: (y) => (el.scrollTop = y) })
  }

  const { scrollYProgress } = useScroll({ container: scroller })
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 30, restDelta: 0.001 })

  const foundations = topic.buildsOn.map((id) => find(id)!)
  const related = topic.related.map((id) => find(id)!)
  const next = space.topics.filter((t) => t.buildsOn.includes(topic.id))
  // Topics from other chapters or spaces say where they live, the way FTB Quests brackets a dependency's chapter.
  const home = (t: Topic) =>
    t.space !== topic.space || t.chapter !== topic.chapter ? <small className="cc-home">{homeName(course, t, space)}</small> : null
  const step = chapter.route ? chapter.links.findIndex((l) => l.topic === topic.id) : -1
  const nextLink = step >= 0 ? chapter.links[step + 1] : undefined
  const nextStep = nextLink && find(nextLink.topic)!

  const sources = topic.sources.length > 0 && (
    <section className="cc-sources" aria-labelledby={`${topic.id}-sources`}>
      <h3 id={`${topic.id}-sources`}>Sources &amp; further reading</h3>
      <ol>
        {topic.sources.map((source) => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noreferrer">
              <span className="cc-source-title">{source.title}</span>
              <span className="cc-source-host">{hostOf(source.url)} ↗</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  )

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
        className={`cc-card${long ? ' cc-card--long' : ''}`}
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
        <motion.div className="cc-progress" style={{ scaleX: progress }} aria-hidden />
        <button type="button" className="cc-close" onClick={onClose} aria-label="Close lesson">
          ×
        </button>
        <div ref={scroller} className="cc-card-scroll">
          <header className="cc-card-header">
            <div className="cc-eyebrow">
              {space.chapters.length > 1 ? `${space.title} · ${homeOf(course, topic).title}` : space.title}
              {step >= 0 && (
                <span className="cc-chip">
                  {chapter.title} · step {step + 1} of {chapter.links.length}
                </span>
              )}
              {topic.optional && <span className="cc-chip">Optional</span>}
              {state !== 'further' && <span className={`cc-chip cc-chip--${state}`}>{state === 'completed' ? 'Finished' : 'Up next'}</span>}
            </div>
            <h2>{topic.title}</h2>
            {topic.summary && <p className="cc-summary">{topic.summary}</p>}
            <div className="cc-meta">
              <span>{topic.minutes} min read</span>
              {topic.sections.length > 0 && <span>{topic.sections.length} sections</span>}
              {topic.sources.length > 0 && <span>{topic.sources.length} sources</span>}
            </div>
          </header>
          {foundations.length > 0 && (
            <section className="cc-foundations" aria-label="Builds on">
              <span className="cc-foundations-label">Builds on</span>
              {foundations.map((t) => {
                const known = stateOf(t) === 'completed'
                return (
                  <span key={t.id} className={`cc-foundation${known ? ' is-known' : ''}`}>
                    <button type="button" className="cc-foundation-go" onClick={() => go(t.id)}>
                      {t.title}
                      {home(t)}
                    </button>
                    <button type="button" className="cc-foundation-known" aria-pressed={known} onClick={() => onToggleComplete(t.id)}>
                      {known ? '✓ Known' : 'I know this'}
                    </button>
                  </span>
                )
              })}
            </section>
          )}
          {related.length > 0 && (
            <section className="cc-foundations cc-related" aria-label="Related">
              <span className="cc-foundations-label">Related</span>
              {related.map((t) => (
                <button key={t.id} type="button" className="cc-link" onClick={() => go(t.id)}>
                  {t.title}
                  {home(t)}
                  {stateOf(t) === 'completed' && <small>✓</small>}
                </button>
              ))}
            </section>
          )}
          <div className="cc-lesson-grid">
            {long && (
              <nav className="cc-toc" aria-label="Sections">
                <ol>
                  {topic.sections.map((title, i) => (
                    <li key={title + i} className={i === active ? 'is-active' : undefined}>
                      <button type="button" onClick={() => jump(i)} aria-current={i === active ? 'location' : undefined}>
                        <span className="cc-toc-index">{String(i + 1).padStart(2, '0')}</span>
                        {title}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            )}
            <div ref={body} className="cc-lesson">
              {Content ? (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.35 }}>
                  <Content components={{ Term, Figure, pre: CodeBlock, ...components }} />
                </motion.div>
              ) : (
                <div className="cc-skeleton" />
              )}
              {sources}
            </div>
          </div>
        </div>
        <footer className="cc-card-footer">
          <div className="cc-links">
            {next.length > 0 && <span>Leads to</span>}
            {next.map((t) => (
              <button key={t.id} type="button" className="cc-link" onClick={() => go(t.id)}>
                {t.title}
                {home(t)}
                {t.optional && <small>optional</small>}
              </button>
            ))}
          </div>
          {nextStep && (
            <button
              type="button"
              className="cc-next-step"
              onClick={() => go(nextStep.space === space.id ? `${space.id}/${chapter.id}/${nextStep.id.split('/')[1]}` : nextStep.id)}
            >
              Next step: {nextLink.label ?? nextStep.title} →
            </button>
          )}
          <button type="button" className={`cc-complete${state === 'completed' ? ' is-done' : ''}`} onClick={() => onToggleComplete(topic.id)}>
            {state === 'completed' ? 'Completed ✓' : 'Mark complete'}
          </button>
        </footer>
      </motion.article>
    </motion.div>
  )
}
