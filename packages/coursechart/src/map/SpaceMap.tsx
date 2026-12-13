import { animate, motion, useTransform } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, type ComponentType } from 'react'
import { useCoursechart } from '../context'
import type { Camera, NodeProps, Space, Topic } from '../types'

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

  return (
    <motion.div
      ref={viewport}
      className="cc-viewport"
      initial={{ opacity: 0, scale: 1.15, filter: 'blur(12px)' }}
      animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } }}
      exit={{ opacity: 0, scale: 0.85, filter: 'blur(10px)', transition: { duration: 0.45, ease: [0.7, 0, 0.84, 0] } }}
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
      <motion.div className="cc-world" style={{ x: tx, y: ty, scale: camera.zoom }}>
        <svg className="cc-edges" aria-hidden>
          <defs>
            <filter id="cc-edge-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="3" />
            </filter>
          </defs>
          {space.topics.flatMap((topic, i) =>
            topic.requires.map((id) => {
              const from = byId.get(id)!
              const lit = stateOf(from) === 'completed'
              return <Edge key={`${id}>${topic.id}`} from={from} to={topic} lit={lit} delay={0.2 + i * 0.12} />
            }),
          )}
        </svg>
        {space.topics.map((topic, i) => (
          <motion.button
            key={topic.id}
            type="button"
            className="cc-node-anchor"
            style={{ left: topic.position.x, top: topic.position.y, x: '-50%', y: '-50%' }}
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1, transition: { delay: 0.25 + i * 0.1, type: 'spring', stiffness: 220, damping: 18 } }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.96 }}
            aria-label={`${topic.title} (${stateOf(topic)}${topic.optional ? ', optional' : ''})`}
            onClick={() => go(topic.id)}
          >
            <Node topic={topic} state={stateOf(topic)} selected={selected?.id === topic.id} />
          </motion.button>
        ))}
      </motion.div>
    </motion.div>
  )
}

function Edge({ from, to, lit, delay }: { from: Topic; to: Topic; lit: boolean; delay: number }) {
  const { x: x1, y: y1 } = from.position
  const { x: x2, y: y2 } = to.position
  const bend = (x2 - x1) * 0.5
  const d = `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`
  const className = `cc-edge${lit ? ' cc-edge--lit' : ''}${to.optional ? ' cc-edge--optional' : ''}`
  const draw = { initial: { pathLength: 0 }, animate: { pathLength: 1 }, transition: { delay, duration: 0.9, ease: [0.65, 0, 0.35, 1] as const } }
  return (
    <g className={className}>
      <motion.path className="cc-edge-glow" d={d} filter="url(#cc-edge-glow)" {...draw} />
      <motion.path className="cc-edge-line" d={d} {...draw} />
      <path className="cc-edge-flow" d={d} />
    </g>
  )
}
