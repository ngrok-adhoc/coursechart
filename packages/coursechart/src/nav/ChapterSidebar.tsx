import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useCompact } from '../compact'
import { useCoursechart } from '../context'
import { Legend } from '../map/Legend'
import { chapterTopics } from '../chapters'
import type { Chapter, Space, Topic } from '../types'
import { monogram, pathOrder, spaceProgress } from './outline'

interface ChapterSidebarProps {
  /** The space and chapter the learner is in, or heading to while the map changes. */
  space: Space
  chapter: Chapter
  selected?: Topic
  /** localStorage key prefix that remembers whether the sidebar is expanded and which chapter groups are closed. */
  storageKey: string
}

const chevron = (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="M6 3.5 10.5 8 6 12.5" />
  </svg>
)

/**
 * The current space's chapters, like the chapter list of an FTB Quests book: a rail of chapter icons that
 * expands into chapter groups the learner can fold, with the open chapter's topics listed under it.
 * The space's name at the top and All courses at the bottom go back to the course menu.
 * On phones it is a button with the space and chapter names that opens the list as a drawer over the map.
 */
export function ChapterSidebar({ space, chapter, selected, storageKey }: ChapterSidebarProps) {
  const { course, stateOf, go: navigate, topic: find } = useCoursechart()
  const compact = useCompact()
  const [pinned, setPinned] = useState(() => localStorage.getItem(storageKey) === 'open')
  const [drawer, setDrawer] = useState(false)
  const open = compact ? drawer : pinned
  const toggle = () => {
    if (compact) return setDrawer(!drawer)
    localStorage.setItem(storageKey, pinned ? 'closed' : 'open')
    setPinned(!pinned)
  }
  const groupsKey = `${storageKey}:closed-groups`
  const [closed, setClosed] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(groupsKey) ?? '[]')
    } catch {
      return []
    }
  })
  const fold = (id: string) => {
    const next = closed.includes(id) ? closed.filter((g) => g !== id) : [...closed, id]
    localStorage.setItem(groupsKey, JSON.stringify(next))
    setClosed(next)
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

  const course_ = spaceProgress(space, stateOf)
  const single = space.chapters.length === 1
  const progressOf = (c: Chapter) => {
    const topics = chapterTopics(c, find)
    return { topics, done: topics.filter((t) => stateOf(t) === 'completed').length }
  }

  const outline = (c: Chapter) => {
    const { topics } = progressOf(c)
    // A route keeps its steps in order; other chapters list topics in learning order.
    const ordered = c.route ? topics : pathOrder(topics)
    return (
      <motion.ol
        className="cc-outline"
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: 'auto', opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      >
        {ordered.map((topic, i) => (
          <li key={topic.id}>
            <button
              type="button"
              className={`cc-outline-topic cc-outline-topic--${stateOf(topic)}${topic.optional ? ' is-optional' : ''}${selected?.id === topic.id ? ' is-selected' : ''}`}
              onClick={() => go(c.route && topic.space === space.id ? `${space.id}/${c.id}/${topic.id.split('/')[1]}` : topic.id)}
            >
              <span className="cc-outline-dot" aria-hidden />
              <span className="cc-outline-title">{c.route ? (c.links[i].label ?? topic.title) : topic.title}</span>
              {topic.optional && <small>opt</small>}
            </button>
          </li>
        ))}
      </motion.ol>
    )
  }

  const row = (c: Chapter) => {
    const { topics, done } = progressOf(c)
    const active = c.id === chapter.id
    return (
      <li key={c.id} className={`cc-chapter${active ? ' is-active' : ''}`}>
        <button
          type="button"
          className="cc-chapter-head"
          aria-current={active ? 'page' : undefined}
          title={open ? undefined : `${c.title} · ${done}/${topics.length}`}
          onClick={() => go(`${space.id}/${c.id}`)}
        >
          <ProgressOrb done={done} total={topics.length} mark={c.icon ? <span className="cc-orb-icon" dangerouslySetInnerHTML={{ __html: c.icon }} /> : monogram(c.title)} />
          <span className="cc-chapter-text">
            <span className="cc-chapter-title">{c.title}</span>
            <span className="cc-chapter-meta">
              {done}/{topics.length} {c.route ? 'steps' : 'topics'}
            </span>
          </span>
        </button>
        <AnimatePresence initial={false}>{open && active && outline(c)}</AnimatePresence>
      </li>
    )
  }

  const ungrouped = space.chapters.filter((c) => !c.group)
  return (
    <>
      <AnimatePresence>
        {compact && drawer && (
          <motion.div className="cc-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
        )}
      </AnimatePresence>
      <nav
        className={`cc-sidebar${open ? ' is-open' : ''}`}
        aria-label="Chapters"
        style={space.accent ? ({ '--cc-space-accent': space.accent } as CSSProperties) : undefined}
      >
        <button type="button" className="cc-sidebar-toggle" aria-expanded={open} onClick={toggle} title={open ? 'Collapse chapters' : 'Expand chapters'}>
          {chevron}
          <span className="cc-sidebar-label">Chapters</span>
          <span className="cc-sidebar-current">
            {space.title}
            {!single && <small> / {chapter.title}</small>}
          </span>
        </button>
        <button type="button" className="cc-course-head" onClick={() => go('')} title={open ? 'All courses' : `${space.title} · ${course_.done}/${course_.total}`}>
          <ProgressOrb done={course_.done} total={course_.total} mark={monogram(space.title)} />
          <span className="cc-chapter-text">
            <span className="cc-chapter-title">{space.title}</span>
            <span className="cc-chapter-meta">
              {course_.done}/{course_.total} topics{course.spaces.length > 1 && ' · switch course'}
            </span>
          </span>
        </button>
        {single ? (
          <div className="cc-chapters">
            <AnimatePresence initial={false}>{open && outline(chapter)}</AnimatePresence>
          </div>
        ) : (
          <ul className="cc-chapters">
            {ungrouped.map(row)}
            {space.chapterGroups.map((group) => {
              const members = space.chapters.filter((c) => c.group === group.id)
              if (members.length === 0) return null
              const shut = closed.includes(group.id)
              const done = members.reduce((sum, c) => sum + progressOf(c).done, 0)
              const total = members.reduce((sum, c) => sum + progressOf(c).topics.length, 0)
              // A folded group still shows the chapter the learner is in.
              const shown = shut && open ? members.filter((c) => c.id === chapter.id) : members
              return (
                <li key={group.id} className="cc-chapter-group">
                  <button type="button" className={`cc-group-head${shut ? ' is-shut' : ''}`} aria-expanded={!shut} onClick={() => fold(group.id)} tabIndex={open ? 0 : -1}>
                    {chevron}
                    <span className="cc-group-title">{group.title}</span>
                    <span className="cc-group-count">
                      {done}/{total}
                    </span>
                  </button>
                  <ul>{shown.map(row)}</ul>
                </li>
              )
            })}
          </ul>
        )}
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
export function ProgressOrb({ done, total, mark }: { done: number; total: number; mark: ReactNode }) {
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
