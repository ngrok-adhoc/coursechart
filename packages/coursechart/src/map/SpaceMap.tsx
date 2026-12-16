import { animate, motion, useTransform } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentType, type CSSProperties } from 'react'
import { useCoursechart } from '../context'
import type { Camera, NodeProps, Space, Topic } from '../types'
import { GroupOutlines, GroupTabs, outlinesOf } from './GroupLayer'

const MIN_ZOOM = 0.4
const MAX_ZOOM = 2

interface SpaceMapProps {
  space: Space
  camera: Camera
  node: ComponentType<NodeProps>
  selected?: Topic
}

/** One space's map: pannable, zoomable, with nodes in HTML and edges in SVG. */
export function SpaceMap({ space, camera, node: Node, selected }: SpaceMapProps) {
  const { go, stateOf } = useCoursechart()
  const viewport = useRef<HTMLDivElement>(null)

  // Start each space centred on its topics, or on the topic the URL opened.
  useLayoutEffect(() => {
    const xs = space.topics.map((t) => t.position.x)
    const ys = space.topics.map((t) => t.position.y)
    camera.x.set(selected ? selected.position.x : (Math.min(...xs) + Math.max(...xs)) / 2)
    camera.y.set(selected ? selected.position.y : (Math.min(...ys) + Math.max(...ys)) / 2)
    camera.zoom.set(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [space])

  // Dive into the selected topic so its lesson opens out of the node, and pull back on close.
  const dived = useRef(false)
  useEffect(() => {
    const spring = { type: 'spring', stiffness: 70, damping: 20 } as const
    if (!selected) {
      if (!dived.current) return
      dived.current = false
      const controls = animate(camera.zoom, 1, spring)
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

  // Wheel zoom around the pointer. React's onWheel is passive, so it cannot stop page zoom.
  useEffect(() => {
    const el = viewport.current!
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const zoom = camera.zoom.get()
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * Math.exp(-event.deltaY * 0.0015)))
      const dx = event.clientX - camera.width.get() / 2
      const dy = event.clientY - camera.height.get() / 2
      camera.x.set(camera.x.get() + dx / zoom - dx / next)
      camera.y.set(camera.y.get() + dy / zoom - dy / next)
      camera.zoom.set(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [camera])

  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const tx = useTransform(() => camera.width.get() / 2 - camera.x.get() * camera.zoom.get())
  const ty = useTransform(() => camera.height.get() / 2 - camera.y.get() * camera.zoom.get())
  const byId = new Map(space.topics.map((t) => [t.id, t]))
  const outlines = useMemo(() => outlinesOf(space), [space])
  const groupColor = new Map(space.groups.map((g) => [g.id, g.color]))

  return (
    <motion.div
      ref={viewport}
      className="cc-viewport"
      onPointerDown={(event) => {
        if ((event.target as Element).closest('.cc-node-anchor')) return
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        const d = drag.current
        if (!d || d.id !== event.pointerId) return
        const zoom = camera.zoom.get()
        camera.x.set(camera.x.get() - (event.clientX - d.x) / zoom)
        camera.y.set(camera.y.get() - (event.clientY - d.y) / zoom)
        d.x = event.clientX
        d.y = event.clientY
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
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
          {space.topics.flatMap((topic, i) => [
            ...topic.buildsOn.map((id) => {
              const from = byId.get(id)!
              const lit = stateOf(from) === 'completed'
              return <Edge key={`${id}>${topic.id}`} from={from} to={topic} lit={lit} far={!lit && stateOf(topic) === 'further'} delay={0.2 + i * 0.12} />
            }),
            // Related goes both ways, so draw each pair once.
            ...topic.related
              .filter((id) => id < topic.id)
              .map((id) => {
                const other = byId.get(id)!
                const lit = stateOf(other) === 'completed' || stateOf(topic) === 'completed'
                const far = stateOf(other) === 'further' && stateOf(topic) === 'further'
                return <Edge key={`${id}~${topic.id}`} from={other} to={topic} related lit={lit} far={far} delay={0.2 + i * 0.12} />
              }),
          ])}
        </svg>
        <GroupTabs outlines={outlines} />
        {space.topics.map((topic, i) => (
          <motion.button
            key={topic.id}
            type="button"
            className="cc-node-anchor"
            // A topic in a coloured group takes the group's colour.
            style={{ left: topic.position.x, top: topic.position.y, x: '-50%', y: '-50%', ...(topic.group && groupColor.get(topic.group) ? ({ '--cc-accent': groupColor.get(topic.group) } as CSSProperties) : {}) }}
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1, transition: { delay: 0.25 + i * 0.1, type: 'spring', stiffness: 220, damping: 18 } }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.96 }}
            aria-label={[topic.title, { completed: 'finished', next: 'up next', further: 'further out' }[stateOf(topic)], topic.optional && 'optional'].filter(Boolean).join(', ')}
            onClick={() => go(topic.id)}
          >
            <Node topic={topic} state={stateOf(topic)} selected={selected?.id === topic.id} />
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
  lit: boolean
  far: boolean
  delay: number
}

function Edge({ from, to, related, lit, far, delay }: EdgeProps) {
  const { x: x1, y: y1 } = from.position
  const { x: x2, y: y2 } = to.position
  const bend = (x2 - x1) * 0.5
  // The curve, split at its midpoint so the arrow marker can sit there.
  const [ax, bx, cx] = [x1 + bend / 2, (x1 + bend + x2 - bend) / 2, x2 - bend / 2]
  const [ay, cy] = [y1, y2]
  const [mx, my] = [(x1 + 3 * (x1 + bend) + 3 * (x2 - bend) + x2) / 8, (y1 + y2) / 2]
  const d = `M ${x1} ${y1} C ${ax} ${ay}, ${(ax + bx) / 2} ${(ay + my) / 2}, ${mx} ${my} C ${(bx + cx) / 2} ${(my + cy) / 2}, ${cx} ${cy}, ${x2} ${y2}`
  const className = `cc-edge${related ? ' cc-edge--related' : ''}${lit ? ' cc-edge--lit' : ''}${far ? ' cc-edge--far' : ''}${to.optional ? ' cc-edge--optional' : ''}`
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
