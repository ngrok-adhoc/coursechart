import type { CSSProperties } from 'react'
import type { Group, Space, Topic } from '../types'

/** Half of each kind's node size, so outlines clear the node they hold. */
const radius = { landmark: 46, topic: 32, detail: 20 }
const PAD = 36
/** Each level of nesting adds this much room, so a parent's outline sits outside its children's. */
const NEST = 26

/** Convex hull of points, counter-clockwise (monotone chain). */
function hull(points: [number, number][]) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: [number, number][]) => {
    const out: [number, number][] = []
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    return out.slice(0, -1)
  }
  return [...half(p), ...half(p.reverse())]
}

interface Outline {
  group: Group
  d: string
  /** Where the name tab sits: the top of the outline. */
  tab: { x: number; y: number }
}

/** Every group's outline: a rounded hull around its topics and its nested groups' topics. */
export function outlinesOf(space: Space): Outline[] {
  const byId = new Map(space.groups.map((g) => [g.id, g]))
  const chain = (id?: string) => {
    const out: Group[] = []
    for (let g = id ? byId.get(id) : undefined; g && !out.includes(g); g = g.parent ? byId.get(g.parent) : undefined) out.push(g)
    return out
  }
  return space.groups
    .map((group) => {
      const members: { topic: Topic; depth: number }[] = []
      for (const topic of space.topics) {
        const depth = chain(topic.group).indexOf(group)
        if (depth >= 0) members.push({ topic, depth })
      }
      if (!members.length) return undefined
      const points = members.flatMap(({ topic, depth }) => {
        const r = radius[topic.kind] + PAD + depth * NEST
        // Labels hang below nodes, so give the bottom more room.
        return Array.from({ length: 32 }, (_, k): [number, number] => {
          const a = (k / 32) * 2 * Math.PI
          const s = Math.sin(a)
          return [topic.position.x + r * Math.cos(a), topic.position.y + s * (s > 0 ? r + 22 : r)]
        })
      })
      const h = hull(points)
      const top = h.reduce((a, b) => (b[1] < a[1] ? b : a))
      return { group, d: `M${h.map((p) => p.join(' ')).join('L')}Z`, tab: { x: top[0], y: top[1] } }
    })
    .filter((o) => o !== undefined)
}

/** Faint dashed outlines behind the map, one per group, parents first. */
export function GroupOutlines({ outlines }: { outlines: Outline[] }) {
  return (
    <svg className="cc-groups" aria-hidden>
      {outlines.map(({ group, d }) => (
        <path key={group.id} className="cc-group-outline" d={d} style={{ '--cc-group': group.color ?? 'var(--cc-accent)' } as CSSProperties} />
      ))}
    </svg>
  )
}

/** Each group's name tab, drawn over the edges so it stays readable. */
export function GroupTabs({ outlines }: { outlines: Outline[] }) {
  return outlines.map(({ group, tab }) => (
    <div key={group.id} className="cc-group-tab" style={{ left: tab.x, top: tab.y, '--cc-group': group.color ?? 'var(--cc-accent)' } as CSSProperties}>
      {group.icon && <span aria-hidden dangerouslySetInnerHTML={{ __html: group.icon }} />}
      {group.title}
    </div>
  ))
}
