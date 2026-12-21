import type { CSSProperties } from 'react'
import type { Group, NodeLink, Topic } from '../types'

/** The parts of a map that outlines and fitting need. */
interface MapShape {
  topics: Topic[]
  groups: Group[]
  /** Linked topics, whose labels are the link's label and a line naming where they live. */
  links?: Map<string, NodeLink>
}

/** Half of each kind's node size, so outlines clear the node they hold. */
const radius = { landmark: 46, topic: 32, detail: 20 }
/** Room between a topic and the outline that holds it. */
const PAD = 32
/** Room between a nested sector's outline and its parent's, enough to keep their tabs apart. */
const NEST = 40
/** Corner rounding, the same for every sector so nested outlines run parallel. */
const CORNER = 18

interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface Outline {
  group: Group
  box: Box
}

const grow = (b: Box, by: number): Box => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by })
const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })

/**
 * The area a topic covers: its node, and the label that hangs below it, estimated from the title.
 * Zoomed out, landmark labels grow to stay readable (see .cc-node--landmark .cc-node-label).
 */
function topicBox(topic: Topic, zoom = 1, link?: NodeLink): Box {
  const r = radius[topic.kind]
  const { x, y } = topic.position
  const grown = topic.kind === 'landmark' ? Math.max(1, 0.8 / zoom) : 1
  // A link's second line names the topic, or where it lives, in small capitals about as wide per letter as the title.
  const chars = link ? Math.max((link.label ?? topic.title).length, (link.label ? topic.title : `${link.home} ↗`).length) : topic.title.length
  const half = Math.max(r, chars * (topic.kind === 'landmark' ? 4.4 : 3.8) * grown)
  return { x0: x - half, y0: y - r, x1: x + half, y1: y + r + (34 + (topic.optional || link ? 14 : 0)) * grown }
}

/**
 * Every group's outline: a rectangle around its own topics with even padding, which also
 * holds each nested group's rectangle with a wider gap.
 */
export function outlinesOf(space: MapShape): Outline[] {
  const boxes = new Map<string, Box | undefined>()
  const boxOf = (group: Group, seen: Group[] = []): Box | undefined => {
    if (boxes.has(group.id)) return boxes.get(group.id)
    if (seen.includes(group)) return undefined
    let box: Box | undefined
    for (const topic of space.topics) {
      if (topic.group !== group.id) continue
      const b = grow(topicBox(topic), PAD)
      box = box ? union(box, b) : b
    }
    for (const child of space.groups) {
      if (child.parent !== group.id) continue
      const inner = boxOf(child, [...seen, group])
      if (!inner) continue
      const b = grow(inner, NEST)
      box = box ? union(box, b) : b
    }
    boxes.set(group.id, box)
    return box
  }
  return space.groups.flatMap((group) => {
    const box = boxOf(group)
    return box ? [{ group, box }] : []
  })
}

/** A tab's width on screen, estimated from its title: 11px uppercase mono with wide letter spacing, an icon and padding. */
const tabWidth = (group: Group) => group.title.length * 8.4 + (group.icon ? 19 : 0) + 22

/** The area the whole map covers at a zoom: every topic with its label, and every outline with its tab. */
export function boundsOf(space: MapShape, outlines: Outline[], zoom: number): Box {
  // Tabs keep their size on screen, so zoomed out they can reach past their outline's right edge.
  const tabbed = outlines.map(({ group, box }) => ({ ...box, y0: box.y0 - 14 / zoom, x1: Math.max(box.x1, box.x0 + CORNER + 6 + tabWidth(group) / Math.min(1, zoom)) }))
  const boxes = [...space.topics.map((t) => topicBox(t, zoom, space.links?.get(t.id))), ...tabbed]
  return boxes.reduce(union)
}

/** Faint dashed outlines behind the map, one per group. */
export function GroupOutlines({ outlines }: { outlines: Outline[] }) {
  return (
    <svg className="cc-groups" aria-hidden>
      {outlines.map(({ group, box }) => (
        <rect
          key={group.id}
          className="cc-group-outline"
          x={box.x0}
          y={box.y0}
          width={box.x1 - box.x0}
          height={box.y1 - box.y0}
          rx={CORNER}
          style={{ '--cc-group': group.color ?? 'var(--cc-accent)' } as CSSProperties}
        />
      ))}
    </svg>
  )
}

/** Each group's name tab on the top edge near its left corner, drawn over the edges so it stays readable. */
export function GroupTabs({ outlines }: { outlines: Outline[] }) {
  return outlines.map(({ group, box }) => (
    <div key={group.id} className="cc-group-tab" style={{ left: box.x0 + CORNER + 6, top: box.y0, '--cc-group': group.color ?? 'var(--cc-accent)' } as CSSProperties}>
      {group.icon && <span aria-hidden dangerouslySetInnerHTML={{ __html: group.icon }} />}
      {group.title}
    </div>
  ))
}
