import type { Space, Topic, TopicState } from '../types'

/** Topics in learning order: each after the topics it builds on among them, then left to right on the map. */
export function pathOrder(topics: Topic[]): Topic[] {
  const byId = new Map(topics.map((t) => [t.id, t]))
  const depths = new Map<string, number>()
  const depth = (topic: Topic): number => {
    let d = depths.get(topic.id)
    if (d === undefined) {
      // A foundation from elsewhere counts as one step in, so a topic that builds on one follows the starting points.
      d = 1 + Math.max(-1, ...topic.buildsOn.map((id) => (byId.has(id) ? depth(byId.get(id)!) : 0)))
      depths.set(topic.id, d)
    }
    return d
  }
  return [...topics].sort((a, b) => depth(a) - depth(b) || a.position.x - b.position.x || a.position.y - b.position.y)
}

/** How far through a space the learner is, and the topic to open next. */
export function spaceProgress(space: Space, stateOf: (topic: Topic) => TopicState) {
  const ordered = pathOrder(space.topics)
  const done = space.topics.filter((t) => stateOf(t) === 'completed').length
  const open = ordered.filter((t) => stateOf(t) === 'next')
  return { ordered, done, total: space.topics.length, next: open.find((t) => !t.optional) ?? open[0] }
}

/** A short mark for a space, used where its title does not fit. */
export const monogram = (title: string) => title.trim().charAt(0).toUpperCase()
