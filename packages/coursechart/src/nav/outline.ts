import type { Space, Topic, TopicState } from '../types'

/** A space's topics in learning order: each after the topics it builds on, then left to right on the map. */
export function pathOrder(space: Space): Topic[] {
  const byId = new Map(space.topics.map((t) => [t.id, t]))
  const depths = new Map<string, number>()
  const depth = (topic: Topic): number => {
    let d = depths.get(topic.id)
    if (d === undefined) {
      d = 1 + Math.max(-1, ...topic.buildsOn.map((id) => depth(byId.get(id)!)))
      depths.set(topic.id, d)
    }
    return d
  }
  return [...space.topics].sort((a, b) => depth(a) - depth(b) || a.position.x - b.position.x || a.position.y - b.position.y)
}

/** How far through a space the learner is, and the topic to open next. */
export function spaceProgress(space: Space, stateOf: (topic: Topic) => TopicState) {
  const ordered = pathOrder(space)
  const done = space.topics.filter((t) => stateOf(t) === 'completed').length
  const open = ordered.filter((t) => stateOf(t) === 'suggested')
  return { ordered, done, total: space.topics.length, next: open.find((t) => !t.optional) ?? open[0] }
}

/** A short mark for a space, used where its title does not fit. */
export const monogram = (title: string) => title.trim().charAt(0).toUpperCase()
