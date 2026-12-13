import { AnimatePresence, animate, motion, MotionConfig, useMotionValue } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { StarfieldBackground } from './background/StarfieldBackground'
import { CoursechartContext, type CoursechartContextValue } from './context'
import { LessonView } from './lesson/LessonView'
import { DefaultNode } from './map/DefaultNode'
import { SpaceMap } from './map/SpaceMap'
import { useProgress } from './progress'
import type { BackgroundProps, Camera, Course, MDXComponents, NodeProps, Topic, TopicState } from './types'

export interface CoursechartProps {
  course: Course
  /** Components lessons can use, such as interactive diagrams. `Term` is always available. */
  components?: MDXComponents
  /** Draws behind the map. Default: the WebGL starfield. Pass null for none. */
  background?: ComponentType<BackgroundProps> | null
  /** Draws each topic on the map. Default: DefaultNode. */
  node?: ComponentType<NodeProps>
  /** localStorage key for progress. Give each course its own. */
  storageKey?: string
}

const DEFAULT_ACCENT = '#6aa8ff'
const readRoute = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''))

/** The whole app: space switcher, map, lesson view and background. Routes with `#/<space>/<topic>`. */
export function Coursechart({ course, components, background: Background = StarfieldBackground, node = DefaultNode, storageKey = 'coursechart:progress' }: CoursechartProps) {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const topics = useMemo(() => new Map(course.spaces.flatMap((s) => s.topics.map((t) => [t.id, t] as const))), [course])
  const [routeSpace, routeTopic] = route.split('/')
  const target = course.spaces.find((s) => s.id === routeSpace) ?? course.spaces[0]
  const { completed, toggle } = useProgress(storageKey)

  // The space on screen trails the route while the warp plays.
  const [shownId, setShownId] = useState(target.id)
  const shown = course.spaces.find((s) => s.id === shownId) ?? target
  const selected = routeTopic && target.id === shown.id ? topics.get(`${shown.id}/${routeTopic}`) : undefined

  const camera: Camera = {
    x: useMotionValue(0),
    y: useMotionValue(0),
    zoom: useMotionValue(1),
    width: useMotionValue(innerWidth),
    height: useMotionValue(innerHeight),
  }
  const cameraRef = useRef(camera).current
  const warp = useMotionValue(0)

  useEffect(() => {
    if (target.id === shownId) return
    let live = true
    const out = animate(warp, 1, { duration: 0.75, ease: [0.55, 0, 0.9, 0.35] })
    out.then(() => {
      if (!live) return
      setShownId(target.id)
      animate(warp, 0, { duration: 1.4, ease: [0.1, 0.7, 0.25, 1] })
    })
    return () => {
      live = false
      out.stop()
    }
  }, [target.id, shownId, warp])

  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      cameraRef.width.set(entry.contentRect.width)
      cameraRef.height.set(entry.contentRect.height)
    })
    observer.observe(root.current!)
    return () => observer.disconnect()
  }, [cameraRef])

  const stateOf = useCallback(
    (topic: Topic): TopicState => (completed.has(topic.id) ? 'completed' : topic.requires.every((r) => completed.has(r)) ? 'available' : 'locked'),
    [completed],
  )
  const go = useCallback((to: string) => {
    location.hash = `#/${to}`
  }, [])
  const context: CoursechartContextValue = useMemo(
    () => ({ course, topic: (id) => topics.get(id), go, stateOf, spaceId: shown.id }),
    [course, topics, go, stateOf, shown.id],
  )
  // The background shifts to the destination's colour during the warp; the map keeps its own.
  const accent = target.accent ?? DEFAULT_ACCENT
  const shownAccent = shown.accent ?? DEFAULT_ACCENT
  const close = useCallback(() => go(shown.id), [go, shown.id])

  return (
    <MotionConfig reducedMotion="user">
      <CoursechartContext.Provider value={context}>
        <div ref={root} className="cc-root" style={{ '--cc-accent': shownAccent } as CSSProperties}>
          {Background && (
            <div className="cc-background">
              <Background camera={cameraRef} warp={warp} accent={accent} />
            </div>
          )}
          <AnimatePresence mode="wait">
            <SpaceMap key={shown.id} space={shown} camera={cameraRef} node={node} selected={selected} />
          </AnimatePresence>
          <header className="cc-topbar">
            <div className="cc-brand">{course.title}</div>
            <nav className="cc-spaces" aria-label="Spaces">
              {course.spaces.map((space) => {
                const done = space.topics.filter((t) => completed.has(t.id)).length
                const active = space.id === target.id
                return (
                  <button
                    key={space.id}
                    type="button"
                    className={`cc-space-tab${active ? ' is-active' : ''}`}
                    style={space.accent ? ({ '--cc-tab-accent': space.accent } as CSSProperties) : undefined}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => go(space.id)}
                  >
                    {active && <motion.span layoutId="cc-tab-indicator" className="cc-tab-indicator" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
                    <span className="cc-tab-title">{space.title}</span>
                    <span className="cc-tab-progress">
                      {done}/{space.topics.length}
                    </span>
                  </button>
                )
              })}
            </nav>
          </header>
          <AnimatePresence mode="wait">
            {selected && <LessonView key={selected.id} topic={selected} components={components} onToggleComplete={() => toggle(selected.id)} onClose={close} />}
          </AnimatePresence>
          <div className="cc-hint">
            <span>{shown.tagline}</span>
            <span className="cc-hint-keys">Drag to pan · Scroll to zoom</span>
          </div>
        </div>
      </CoursechartContext.Provider>
    </MotionConfig>
  )
}
