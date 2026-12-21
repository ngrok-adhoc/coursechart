import { AnimatePresence, animate, motion, MotionConfig, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties } from 'react'
import { StarfieldBackground } from './background/StarfieldBackground'
import { CoursechartContext, type CoursechartContextValue } from './context'
import { LessonView } from './lesson/LessonView'
import { DefaultNode } from './map/DefaultNode'
import { Legend } from './map/Legend'
import { ChapterSidebar } from './nav/ChapterSidebar'
import { CourseMenu } from './nav/CourseMenu'
import { SpaceMap } from './map/SpaceMap'
import { mapOf, resolveRoute } from './chapters'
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

/** The whole app: course menu, chapters sidebar, map, lesson view and background. Routes with `#/<space>/<chapter or topic>[/<topic>]`; `#/` opens the course menu. */
export function Coursechart({ course, components, background: Background = StarfieldBackground, node = DefaultNode, storageKey = 'coursechart:progress' }: CoursechartProps) {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  const topics = useMemo(() => new Map(course.spaces.flatMap((s) => s.topics.map((t) => [t.id, t] as const))), [course])
  const find = useCallback((id: string) => topics.get(id), [topics])
  const { completed, toggle } = useProgress(storageKey)

  // Each space reopens on the chapter the learner was last in.
  const chaptersKey = `${storageKey}:chapters`
  const [lastChapters, setLastChapters] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem(chaptersKey) ?? '{}')
    } catch {
      return {}
    }
  })
  const parts = route.split('/')
  const resolved = resolveRoute(course, parts, find, (space) => lastChapters[space.id])

  // `#/` opens the course menu over the space last on screen. The chapter on screen trails the route while the warp or slide plays.
  const menu = !parts[0]
  const lastKey = `${storageKey}:last-space`
  const [lastId] = useState(() => localStorage.getItem(lastKey) ?? undefined)
  const fallback = () => {
    const space = course.spaces.find((s) => s.id === lastId) ?? course.spaces[0]
    return resolveRoute(course, [space.id], find, (s) => lastChapters[s.id])!
  }
  const target = resolved ?? (menu ? undefined : fallback())
  const [shownKey, setShownKey] = useState(() => {
    const t = target ?? fallback()
    return `${t.space.id}/${t.chapter.id}`
  })
  const [shownSpaceId, shownChapterId] = shownKey.split('/')
  const shown = course.spaces.find((s) => s.id === shownSpaceId) ?? course.spaces[0]
  const shownChapter = shown.chapters.find((c) => c.id === shownChapterId) ?? shown.chapters[0]
  const goal = target ?? { space: shown, chapter: shownChapter, topic: undefined }
  const [visitedId, setVisitedId] = useState(lastId)
  useEffect(() => {
    if (menu) return
    localStorage.setItem(lastKey, goal.space.id)
    setVisitedId(goal.space.id)
    setLastChapters((previous) => {
      if (previous[goal.space.id] === goal.chapter.id) return previous
      const next = { ...previous, [goal.space.id]: goal.chapter.id }
      localStorage.setItem(chaptersKey, JSON.stringify(next))
      return next
    })
  }, [menu, lastKey, chaptersKey, goal.space.id, goal.chapter.id])

  const shownMap = useMemo(() => mapOf(course, shown, shownChapter, find), [course, shown, shownChapter, find])
  const onScreen = goal.space.id === shown.id && goal.chapter.id === shownChapter.id
  // The selected topic as this map places it, which for a linked topic is where the link puts it.
  const selected = onScreen && goal.topic ? shownMap.topics.find((t) => t.id === goal.topic!.id) : undefined

  const camera: Camera = {
    x: useMotionValue(0),
    y: useMotionValue(0),
    zoom: useMotionValue(1),
    width: useMotionValue(innerWidth),
    height: useMotionValue(innerHeight),
  }
  const cameraRef = useRef(camera).current
  const warp = useMotionValue(0)
  const fade = useMotionValue(1)
  const arriving = useMotionValue(false)
  const reducedMotion = useReducedMotion()

  // The jump accelerates out of the current space, switches spaces at full speed, and decelerates
  // into the next one. Both halves move forward: the old map flies past, the new one comes from afar.
  const goalKey = `${goal.space.id}/${goal.chapter.id}`
  useEffect(() => {
    if (goal.space.id === shown.id) {
      // Arrive, or settle back if the jump was cancelled before the switch.
      if (warp.get() === 0) return
      const settle = animate(warp, 0, { duration: 1.25, ease: [0.05, 0.6, 0.2, 1] })
      return () => settle.stop()
    }
    if (reducedMotion) {
      setShownKey(goalKey)
      return
    }
    let live = true
    arriving.set(false)
    const depart = animate(warp, 1, { duration: 0.7, ease: [0.55, 0, 0.9, 0.35] })
    depart.then(() => {
      if (!live) return
      arriving.set(true)
      fade.set(1)
      setShownKey(goalKey)
    })
    return () => {
      live = false
      depart.stop()
    }
  }, [goal.space.id, goalKey, shown.id, warp, arriving, fade, reducedMotion])

  // Moving between chapters of one space pans the camera sideways in chapter order, so the map and the stars drift
  // together, while the map fades. The next chapter then pans in from the other side. The warp is kept for spaces.
  const arrival = useRef(0)
  useEffect(() => {
    if (goal.space.id !== shown.id || goal.chapter.id === shownChapter.id) return
    const index = (id: string) => shown.chapters.findIndex((c) => c.id === id)
    const dir = index(goal.chapter.id) > index(shownChapter.id) ? 1 : -1
    if (reducedMotion) {
      setShownKey(goalKey)
      return
    }
    let live = true
    const shift = (dir * cameraRef.width.get() * 0.4) / cameraRef.zoom.get()
    const pan = animate(cameraRef.x, cameraRef.x.get() + shift, { duration: 0.3, ease: [0.55, 0, 0.9, 0.35] })
    const out = animate(fade, 0, { duration: 0.25 })
    pan.then(() => {
      if (!live) return
      arrival.current = dir
      setShownKey(goalKey)
    })
    return () => {
      live = false
      pan.stop()
      out.stop()
      if (arrival.current === 0 && fade.get() < 1) animate(fade, 1, { duration: 0.2 })
    }
  }, [goal.space.id, goal.chapter.id, goalKey, shown, shownChapter.id, cameraRef, fade, reducedMotion])
  // Runs after the new map has set the camera to its home.
  useLayoutEffect(() => {
    const dir = arrival.current
    if (!dir) return
    arrival.current = 0
    if (!selected) {
      const home = cameraRef.x.get()
      cameraRef.x.set(home - (dir * cameraRef.width.get() * 0.4) / cameraRef.zoom.get())
      animate(cameraRef.x, home, { duration: 0.55, ease: [0.16, 1, 0.3, 1] })
    }
    animate(fade, 1, { duration: 0.4 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKey])

  const mapScale = useTransform(() => {
    const w = warp.get()
    return arriving.get() ? 1 / (1 + 1.6 * w) : 1 + 1.8 * w * w
  })
  const mapOpacity = useTransform(() => {
    const w = warp.get()
    return fade.get() * (1 - (arriving.get() ? smoothstep(0.1, 0.8, w) : smoothstep(0.25, 0.85, w)))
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
    () => ({ course, topic: find, go, stateOf, spaceId: shown.id }),
    [course, find, go, stateOf, shown.id],
  )
  // The background shifts to the destination's colour during the warp; the map keeps its own.
  const accent = goal.space.accent ?? DEFAULT_ACCENT
  const shownAccent = shown.accent ?? DEFAULT_ACCENT
  const close = useCallback(() => go(`${shown.id}/${shownChapter.id}`), [go, shown.id, shownChapter.id])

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
            <SpaceMap key={shownKey} space={shown} chapter={shownChapter} map={shownMap} camera={cameraRef} node={node} selected={selected} />
          </motion.div>
          <ChapterSidebar space={goal.space} chapter={goal.chapter} selected={goal.topic} storageKey={`${storageKey}:sidebar`} />
          <AnimatePresence mode="wait">
            {menu && <CourseMenu key="menu" lastSpaceId={visitedId} onClose={close} />}
            {selected && <LessonView key={selected.id} topic={topics.get(selected.id)!} chapter={shownChapter} components={components} onToggleComplete={toggle} onClose={close} />}
          </AnimatePresence>
          <div className="cc-hint">
            <span>{shown.tagline}</span>
            <Legend />
            <span className="cc-hint-keys">
              Drag to pan · <span className="cc-hint-mouse">Scroll</span>
              <span className="cc-hint-touch">Pinch</span> to zoom
            </span>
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
