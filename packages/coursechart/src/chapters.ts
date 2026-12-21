import type { Chapter, Course, NodeLink, Space, Topic } from './types'

/** The chapter a topic lives in. */
export const homeOf = (course: Course, topic: Topic): Chapter => {
  const space = course.spaces.find((s) => s.id === topic.space)!
  return space.chapters.find((c) => c.id === topic.chapter)!
}

/** Where a topic lives, as a reader would name it from inside `space`: its chapter there, or else its space. */
export const homeName = (course: Course, topic: Topic, space: Space) =>
  topic.space === space.id ? homeOf(course, topic).title : course.spaces.find((s) => s.id === topic.space)!.title

/** A chapter's topics as the sidebar and progress count them: its own, or the steps of a route. */
export const chapterTopics = (chapter: Chapter, find: (id: string) => Topic | undefined): Topic[] =>
  chapter.route ? chapter.links.map((l) => find(l.topic)!) : chapter.topics

export interface ChapterMap {
  /** Every node on the map, its own topics first. Linked topics are copies placed where the link puts them. */
  topics: Topic[]
  groups: Chapter['groups']
  route: boolean
  /** The links, by topic id. */
  links: Map<string, NodeLink>
}

/** What a chapter's map draws: its own topics, and the topics it links to from elsewhere at their place on this map. */
export function mapOf(course: Course, space: Space, chapter: Chapter, find: (id: string) => Topic | undefined): ChapterMap {
  const links = new Map<string, NodeLink>()
  const linked = chapter.links.map((link, i) => {
    const topic = find(link.topic)!
    links.set(topic.id, { home: homeName(course, topic, space), step: chapter.route ? i + 1 : undefined, label: link.label })
    // The home chapter's groups mean nothing on this map.
    return { ...topic, position: link.position, group: undefined }
  })
  return { topics: [...chapter.topics, ...linked], groups: chapter.groups, route: chapter.route, links }
}

/** Resolves `#/<space>[/<chapter or topic>[/<topic>]]`. A topic alone opens in the chapter it lives in. */
export function resolveRoute(course: Course, parts: string[], find: (id: string) => Topic | undefined, lastChapter: (space: Space) => string | undefined) {
  const space = course.spaces.find((s) => s.id === parts[0])
  if (!space) return undefined
  const chapterById = (id: string | undefined) => space.chapters.find((c) => c.id === id)
  let chapter = chapterById(parts[1])
  let topic: Topic | undefined
  if (chapter && parts[2]) {
    topic = find(`${space.id}/${parts[2]}`)
    // A topic that isn't on this chapter's map opens in its own chapter.
    if (topic && topic.chapter !== chapter.id && !chapter.links.some((l) => l.topic === topic!.id)) chapter = chapterById(topic.chapter)
  } else if (!chapter && parts[1]) {
    topic = find(`${space.id}/${parts[1]}`)
    chapter = topic && chapterById(topic.chapter)
  }
  chapter ??= chapterById(lastChapter(space)) ?? space.chapters[0]
  return { space, chapter, topic }
}
