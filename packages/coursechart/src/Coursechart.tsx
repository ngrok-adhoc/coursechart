import { AnimatePresence, animate, motion, MotionConfig, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { StarfieldBackground } from './background/StarfieldBackground'
import { CoursechartContext, type CoursechartContextValue } from './context'
import { LessonView } from './lesson/LessonView'
import { DefaultNode } from './map/DefaultNode'
import { ChapterSidebar } from './nav/ChapterSidebar'
import { CourseMenu } from './nav/CourseMenu'
import { SpaceMap } from './map/SpaceMap'
import { useProgress } from './progress'
import type { BackgroundProps, Camera, Course, MDXComponents, NodeProps, Topic, TopicState } from './types'

export interface CoursechartProps {
  course: Course
  /** Components lessons can use, such as interactive diagrams. `Term` and `Figure` are always available. */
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

/** The whole app: course menu, chapters sidebar, map, lesson view and background. Routes with `#/<space>/<topic>`; `#/` opens the course menu. */
export function Coursechart({ course, components, background: Background = StarfieldBackground, node = DefaultNode, storageKey = 'coursechart:progress' }: CoursechartProps) {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const topics = useMemo(() => new Map(course.spaces.flatMap((s) => s.topics.map((t) => [t.id, t] as const))), [course])
  const [routeSpace, routeTopic] = route.split('/')
  const { completed, toggle } = useProgress(storageKey)

  // `#/` opens the course menu over the space last on screen. The space on screen trails the route while the warp plays.
  const menu = !routeSpace
  const lastKey = `${storageKey}:last-space`
  const [lastId] = useState(() => localStorage.getItem(lastKey) ?? undefined)
  const [shownId, setShownId] = useState(() => (course.spaces.find((s) => s.id === (routeSpace || lastId)) ?? course.spaces[0]).id)
  const shown = course.spaces.find((s) => s.id === shownId) ?? course.spaces[0]
  const target = course.spaces.find((s) => s.id === routeSpace) ?? (menu ? shown : course.spaces[0])
  const [visitedId, setVisitedId] = useState(lastId)
  useEffect(() => {
    if (menu) return
    localStorage.setItem(lastKey, target.id)
    setVisitedId(target.id)
  }, [menu, lastKey, target.id])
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

  // Every topic a topic connects to, in either direction and of either kind.
  const neighbours = useMemo(() => {
    const map = new Map([...topics.keys()].map((id) => [id, new Set<string>()]))
    for (const t of topics.values()) {
      for (const id of [...t.buildsOn, ...t.related]) {
        map.get(t.id)!.add(id)
        map.get(id)!.add(t.id)
      }
    }
    return map
  }, [topics])
  const stateOf = useCallback(
    (topic: Topic): TopicState =>
      completed.has(topic.id)
        ? 'completed'
        : topic.buildsOn.length === 0 || [...neighbours.get(topic.id)!].some((id) => completed.has(id))
          ? 'next'
          : 'further',
    [completed, neighbours],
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
          <ChapterSidebar current={target} selected={selected} storageKey={`${storageKey}:sidebar`} />
          <AnimatePresence mode="wait">
            {menu && <CourseMenu key="menu" lastSpaceId={visitedId} onClose={close} />}
            {selected && <LessonView key={selected.id} topic={selected} components={components} onToggleComplete={toggle} onClose={close} />}
          </AnimatePresence>
          <div className="cc-hint">
            <span>{shown.tagline}</span>
            <div className="cc-legend" aria-hidden>
              <span><i className="cc-key cc-key--completed" />Finished</span>
              <span><i className="cc-key cc-key--next" />Up next</span>
              <span><i className="cc-key cc-key--further" />Further out</span>
              <span>
                <svg className="cc-key-line" viewBox="0 0 28 10"><path d="M2 5H26M17 1.5L21 5L17 8.5" /></svg>
                Builds on
              </span>
              <span>
                <svg className="cc-key-line cc-key-line--related" viewBox="0 0 28 10"><path d="M3 5H25" /></svg>
                Related
              </span>
            </div>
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
