import { AnimatePresence, animate, motion, MotionConfig, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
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
  const arriving = useMotionValue(false)
  const reducedMotion = useReducedMotion()

  // The jump accelerates out of the current space, switches spaces at full speed, and decelerates
  // into the next one. Both halves move forward: the old map flies past, the new one comes from afar.
  useEffect(() => {
    if (target.id === shownId) {
      // Arrive, or settle back if the jump was cancelled before the switch.
      if (warp.get() === 0) return
      const settle = animate(warp, 0, { duration: 1.25, ease: [0.05, 0.6, 0.2, 1] })
      return () => settle.stop()
    }
    if (reducedMotion) {
      setShownId(target.id)
      return
    }
    let live = true
    arriving.set(false)
    const depart = animate(warp, 1, { duration: 0.7, ease: [0.55, 0, 0.9, 0.35] })
    depart.then(() => {
      if (!live) return
      arriving.set(true)
      setShownId(target.id)
    })
    return () => {
      live = false
      depart.stop()
    }
  }, [target.id, shownId, warp, arriving, reducedMotion])

  const mapScale = useTransform(() => {
    const w = warp.get()
    return arriving.get() ? 1 / (1 + 1.6 * w) : 1 + 1.8 * w * w
  })
  const mapOpacity = useTransform(() => {
    const w = warp.get()
    return 1 - (arriving.get() ? smoothstep(0.1, 0.8, w) : smoothstep(0.25, 0.85, w))
  })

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
              <Background camera={cameraRef} warp={warp} arriving={arriving} accent={accent} />
            </div>
          )}
          <motion.div className="cc-map-layer" style={{ scale: mapScale, opacity: mapOpacity }}>
            <SpaceMap key={shown.id} space={shown} camera={cameraRef} node={node} selected={selected} />
          </motion.div>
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

const smoothstep = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
