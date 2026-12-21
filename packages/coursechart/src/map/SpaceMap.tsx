import { animate, motion, useTransform } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentType, type CSSProperties, type PointerEvent } from 'react'
import { useCoursechart } from '../context'
import type { ChapterMap } from '../chapters'
import type { Camera, Chapter, NodeProps, Space, Topic } from '../types'
import { COMPACT } from '../compact'
import { boundsOf, GroupOutlines, GroupTabs, outlinesOf } from './GroupLayer'

const MIN_ZOOM = 0.4
const MAX_ZOOM = 2

interface SpaceMapProps {
  space: Space
  chapter: Chapter
  /** What the chapter's map draws, from mapOf. */
  map: ChapterMap
  camera: Camera
  node: ComponentType<NodeProps>
  selected?: Topic
}

/** One chapter's map: pannable, zoomable, with nodes in HTML and edges in SVG. */
export function SpaceMap({ space, chapter, map, camera, node: Node, selected }: SpaceMapProps) {
  const { go, stateOf } = useCoursechart()
  const viewport = useRef<HTMLDivElement>(null)

  const outlines = useMemo(() => outlinesOf(map), [map])
  // Where the map rests: the whole chapter fitted into the screen around the chapters sidebar and the hint bar, at most at full size.
  const home = useRef({ x: 0, y: 0, zoom: 1 })
  const findHome = () => {
    const compact = matchMedia(COMPACT).matches
    // On phones the chapters button sits above the map; elsewhere the sidebar covers the left edge.
    const sidebar = viewport.current?.closest('.cc-root')?.querySelector('.cc-sidebar')?.getBoundingClientRect()
    const [top, right, bottom, left] = compact ? [72, 16, 16, 16] : [32, 32, 72, (sidebar?.right ?? 0) + 24]
    // Labels grow as the map zooms out, so fit at full size, then refit at the zoom that gives until it settles.
    let zoom = 1
    let b = boundsOf(map, outlines, zoom)
    for (let pass = 0; pass < 3; pass++) {
      zoom = Math.min(1, (camera.width.get() - left - right) / (b.x1 - b.x0), (camera.height.get() - top - bottom) / (b.y1 - b.y0))
      b = boundsOf(map, outlines, zoom)
    }
    home.current = { x: (b.x0 + b.x1) / 2 - (left - right) / 2 / zoom, y: (b.y0 + b.y1) / 2 - (top - bottom) / 2 / zoom, zoom }
    return home.current
  }
  const minZoom = () => Math.min(MIN_ZOOM, home.current.zoom)

  // Start each chapter at home, or on the topic the URL opened.
  useLayoutEffect(() => {
    const { x, y, zoom } = findHome()
    camera.x.set(selected ? selected.position.x : x)
    camera.y.set(selected ? selected.position.y : y)
    camera.zoom.set(zoom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])

  // Dive into the selected topic so its lesson opens out of the node, and pull back on close.
  const dived = useRef(false)
  useEffect(() => {
    const spring = { type: 'spring', stiffness: 70, damping: 20 } as const
    if (!selected) {
      if (!dived.current) return
      dived.current = false
      const controls = animate(camera.zoom, home.current.zoom, spring)
      return () => controls.stop()
    }
    dived.current = true
    const controls = [
      animate(camera.x, selected.position.x, spring),
      animate(camera.y, selected.position.y, spring),
      animate(camera.zoom, 1.6, spring),
    ]
    return () => controls.forEach((c) => c.stop())
  }, [selected, camera])

  // Until the learner moves the map, follow the screen as it rotates or resizes.
  const moved = useRef(false)
  useEffect(() => {
    const refit = () => {
      if (moved.current || dived.current) return
      const { x, y, zoom } = findHome()
      camera.x.set(x)
      camera.y.set(y)
      camera.zoom.set(zoom)
    }
    const offWidth = camera.width.on('change', refit)
    const offHeight = camera.height.on('change', refit)
    return () => {
      offWidth()
      offHeight()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, camera])

  // Zoom by `factor` around a point on screen, keeping the map under it in place.
  const zoomAt = (factor: number, clientX: number, clientY: number) => {
    const zoom = camera.zoom.get()
    const next = Math.min(MAX_ZOOM, Math.max(minZoom(), zoom * factor))
    const dx = clientX - camera.width.get() / 2
    const dy = clientY - camera.height.get() / 2
    camera.x.set(camera.x.get() + dx / zoom - dx / next)
    camera.y.set(camera.y.get() + dy / zoom - dy / next)
    camera.zoom.set(next)
  }

  // Wheel zoom around the pointer. React's onWheel is passive, so it cannot stop page zoom.
  useEffect(() => {
    const el = viewport.current!
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      moved.current = true
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera])

  // One pointer pans and two pinch. A press on a node becomes a pan once it travels, and then does not open the topic.
  const pointers = useRef(new Map<number, { x: number; y: number }>()).current
  const press = useRef({ x: 0, y: 0, dragging: false })
  const spread = () => {
    const [a, b] = [...pointers.values()]
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, d: 0 }
  }
  const release = (event: PointerEvent) => {
    pointers.delete(event.pointerId)
  }
  const tx = useTransform(() => camera.width.get() / 2 - camera.x.get() * camera.zoom.get())
  const ty = useTransform(() => camera.height.get() / 2 - camera.y.get() * camera.zoom.get())
  const byId = new Map(map.topics.map((t) => [t.id, t]))
  const groupColor = new Map(map.groups.map((g) => [g.id, g.color]))
  // On a route, a step opens over the route so its lesson can offer the next step. Other links jump to where the topic lives.
  const open = (topic: Topic) => go(map.route && map.links.has(topic.id) && topic.space === space.id ? `${space.id}/${chapter.id}/${topic.id.split('/')[1]}` : topic.id)
  // Edges join topics that are both on this map. A route joins its steps in order instead.
  const edges = map.route
    ? chapter.links.slice(1).map((link, i) => {
        const from = byId.get(chapter.links[i].topic)!
        const to = byId.get(link.topic)!
        const lit = stateOf(from) === 'completed'
        return <Edge key={`${from.id}>${to.id}`} from={from} to={to} route lit={lit} far={false} delay={0.2 + i * 0.12} />
      })
    : map.topics.flatMap((topic, i) => [
        ...topic.buildsOn
          .filter((id) => byId.has(id))
          .map((id) => {
            const from = byId.get(id)!
            const lit = stateOf(from) === 'completed'
            return <Edge key={`${id}>${topic.id}`} from={from} to={topic} lit={lit} far={!lit && stateOf(topic) === 'further'} delay={0.2 + i * 0.12} />
          }),
        // Related goes both ways, so draw each pair once.
        ...topic.related
          .filter((id) => id < topic.id && byId.has(id))
          .map((id) => {
            const other = byId.get(id)!
            const lit = stateOf(other) === 'completed' || stateOf(topic) === 'completed'
            const far = stateOf(other) === 'further' && stateOf(topic) === 'further'
            return <Edge key={`${id}~${topic.id}`} from={other} to={topic} related lit={lit} far={far} delay={0.2 + i * 0.12} />
          }),
      ])

  return (
    <motion.div
      ref={viewport}
      className="cc-viewport"
      onPointerDown={(event) => {
        // The first finger down starts a new gesture, even if the last one ended without a pointerup.
        if (event.isPrimary) {
          pointers.clear()
          press.current = { x: event.clientX, y: event.clientY, dragging: false }
        }
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }}
      onPointerMove={(event) => {
        const p = pointers.get(event.pointerId)
        if (!p) return
        if (!press.current.dragging) {
          if (pointers.size === 1 && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) < 6) return
          press.current.dragging = moved.current = true
          for (const id of pointers.keys()) event.currentTarget.setPointerCapture(id)
        }
        const before = spread()
        p.x = event.clientX
        p.y = event.clientY
        const after = spread()
        const zoom = camera.zoom.get()
        camera.x.set(camera.x.get() - (after.x - before.x) / zoom)
        camera.y.set(camera.y.get() - (after.y - before.y) / zoom)
        if (before.d > 0 && after.d > 0) zoomAt(after.d / before.d, after.x, after.y)
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onClickCapture={(event) => {
        // A click that ends a pan is not a tap on the node under it. Keyboard clicks have no detail.
        if (press.current.dragging && event.detail > 0) event.stopPropagation()
        press.current.dragging = false
      }}
    >
      <motion.div className={`cc-world${selected ? ' is-behind-lesson' : ''}`} style={{ x: tx, y: ty, scale: camera.zoom, '--cc-zoom': camera.zoom } as never}>
        <GroupOutlines outlines={outlines} />
        <svg className="cc-edges" aria-hidden>
          <defs>
            <filter id="cc-edge-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
            <marker id="cc-arrow" className="cc-arrow" viewBox="0 0 12 12" refX="6" refY="6" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M3 1.5L8.5 6L3 10.5" />
            </marker>
          </defs>
          {edges}
        </svg>
        <GroupTabs outlines={outlines} />
        {map.topics.map((topic, i) => (
          <motion.button
            key={topic.id}
            type="button"
            className={`cc-node-anchor${map.links.has(topic.id) ? ' is-link' : ''}`}
            // A topic in a coloured group takes the group's colour.
            style={{ left: topic.position.x, top: topic.position.y, x: '-50%', y: '-50%', ...(topic.group && groupColor.get(topic.group) ? ({ '--cc-accent': groupColor.get(topic.group) } as CSSProperties) : {}) }}
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1, transition: { delay: 0.25 + i * 0.1, type: 'spring', stiffness: 220, damping: 18 } }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.96 }}
            aria-label={[
              map.links.get(topic.id)?.label ?? topic.title,
              map.links.has(topic.id) && `in ${map.links.get(topic.id)!.home}`,
              { completed: 'finished', next: 'up next', further: 'further out' }[stateOf(topic)],
              topic.optional && 'optional',
            ]
              .filter(Boolean)
              .join(', ')}
            onClick={() => open(topic)}
          >
            <Node topic={topic} state={stateOf(topic)} selected={selected?.id === topic.id} link={map.links.get(topic.id)} />
          </motion.button>
        ))}
      </motion.div>
    </motion.div>
  )
}

interface EdgeProps {
  from: Topic
  to: Topic
  /** Undirected and dotted, instead of a builds-on arrow from `from` to `to`. */
  related?: boolean
  /** A step of a route, drawn as a wide dotted trail. */
  route?: boolean
  lit: boolean
  far: boolean
  delay: number
}

function Edge({ from, to, related, route, lit, far, delay }: EdgeProps) {
  const { x: x1, y: y1 } = from.position
  const { x: x2, y: y2 } = to.position
  // A straight line, with a point at its middle so the arrow marker can sit there.
  const d = `M ${x1} ${y1} L ${(x1 + x2) / 2} ${(y1 + y2) / 2} L ${x2} ${y2}`
  const className = `cc-edge${related ? ' cc-edge--related' : ''}${lit ? ' cc-edge--lit' : ''}${far ? ' cc-edge--far' : ''}${to.optional ? ' cc-edge--optional' : ''}${route ? ' cc-edge--route' : ''}`
  if (related) {
    return (
      <g className={className}>
        <motion.path className="cc-edge-line" d={d} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: delay + 0.3, duration: 0.8 }} />
      </g>
    )
  }
  const draw = { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { delay, duration: 0.9, ease: [0.65, 0, 0.35, 1] as const } }
  return (
    <g className={className}>
      <motion.path className="cc-edge-glow" d={d} filter="url(#cc-edge-glow)" {...draw} />
      <motion.path className="cc-edge-line" d={d} markerMid="url(#cc-arrow)" {...draw} />
      <path className="cc-edge-flow" d={d} />
    </g>
  )
}
