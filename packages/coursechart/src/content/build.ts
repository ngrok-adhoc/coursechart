import { z } from 'zod'
import type { Space, Topic } from '../types'

const slug = /^[a-z0-9][a-z0-9-]*$/

const courseSchema = z.strictObject({
  title: z.string().min(1).default('Coursechart'),
})

const spaceSchema = z.strictObject({
  title: z.string().min(1),
  tagline: z.string().default(''),
  accent: z.string().optional(),
  order: z.number().default(0),
})

const sourceSchema = z.strictObject({
  title: z.string().min(1),
  url: z.url({ protocol: /^https?$/, error: 'must be an http(s) URL' }),
})

const topicSchema = z.strictObject({
  title: z.string().min(1),
  summary: z.string().default(''),
  builds_on: z.array(z.string()).default([]),
  related: z.array(z.string()).default([]),
  optional: z.boolean().default(false),
  position: z.tuple([z.number(), z.number()]),
  sources: z.array(sourceSchema).default([]),
})

export interface TopicSource {
  file: string
  /** The file name without `.mdx`. */
  key: string
  frontmatter: unknown
  body: string
}

export interface SpaceSource {
  /** The folder name. */
  id: string
  /** Path of the space's `space.yaml`. */
  file: string
  meta: unknown
  topics: TopicSource[]
}

export interface CourseSource {
  file: string
  meta: unknown
  spaces: SpaceSource[]
}

export type TopicManifest = Omit<Topic, 'load'> & { file: string }
export type SpaceManifest = Omit<Space, 'topics'> & { topics: TopicManifest[] }
export interface CourseManifest {
  title: string
  spaces: SpaceManifest[]
}

export class CourseError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(`Invalid course content:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    this.name = 'CourseError'
    this.problems = problems
  }
}

const termLink = /<Term\b[^>]*?\bto=["']([^"']+)["']/g
const codeFence = /^(```|~~~)[\s\S]*?^\1/gm
const sectionHeading = /^##[ \t]+(.+?)[ \t#]*$/gm

/** The lesson's `##` headings, which the lesson view lists as its sections. */
function sectionsOf(body: string): string[] {
  return [...body.replace(codeFence, '').matchAll(sectionHeading)].map(([, title]) => title.replace(/[*_`]/g, ''))
}

/** Reading time in minutes, at 200 words a minute, counting code but not markup. */
function minutesOf(body: string): number {
  const words = body.replace(/<[^>]*>/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
  return Math.max(1, Math.round(words / 200))
}

/** Validates course content and resolves topic ids. Throws a CourseError listing every problem. */
export function buildCourse(source: CourseSource): CourseManifest {
  const problems: string[] = []
  const report = (file: string, error: z.ZodError) => {
    for (const issue of error.issues) {
      problems.push(`${file}: ${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`)
    }
  }

  const course = courseSchema.safeParse(source.meta ?? {})
  if (!course.success) report(source.file, course.error)

  const spaces: (SpaceManifest & { order: number })[] = []
  const bodies = new Map<string, string>()
  for (const space of source.spaces) {
    if (!slug.test(space.id)) problems.push(`${space.file}: folder name "${space.id}" must use lowercase letters, digits and dashes`)
    if (space.meta === undefined) {
      problems.push(`${space.file} is missing`)
      continue
    }
    const meta = spaceSchema.safeParse(space.meta)
    if (!meta.success) {
      report(space.file, meta.error)
      continue
    }
    const topics: TopicManifest[] = []
    for (const topic of space.topics) {
      if (!slug.test(topic.key)) problems.push(`${topic.file}: file name must use lowercase letters, digits and dashes`)
      const fm = topicSchema.safeParse(topic.frontmatter)
      if (!fm.success) {
        report(topic.file, fm.error)
        continue
      }
      const { position, builds_on, related, sources, ...rest } = fm.data
      for (const [field, list] of [['builds_on', builds_on], ['related', related]] as const) {
        for (const r of list.filter((r) => r.includes('/'))) {
          problems.push(`${topic.file}: ${field} "${r}", but ${field} only lists topics in the same space by file name. Link other spaces with <Term to="${r}">.`)
        }
      }
      for (const r of related.filter((r) => builds_on.includes(r))) {
        problems.push(`${topic.file}: "${r}" is in both builds_on and related. List it in one.`)
      }
      const seen = new Set<string>()
      for (const source of sources) {
        if (seen.has(source.url)) problems.push(`${topic.file}: sources lists ${source.url} twice`)
        seen.add(source.url)
      }
      const id = `${space.id}/${topic.key}`
      bodies.set(id, topic.body)
      topics.push({
        ...rest,
        id,
        space: space.id,
        buildsOn: builds_on.filter((r) => !r.includes('/')).map((r) => `${space.id}/${r}`),
        related: related.filter((r) => !r.includes('/')).map((r) => `${space.id}/${r}`),
        position: { x: position[0], y: position[1] },
        sources,
        sections: sectionsOf(topic.body),
        minutes: minutesOf(topic.body),
        file: topic.file,
      })
    }
    const { order, ...info } = meta.data
    spaces.push({ id: space.id, ...info, order, topics })
  }

  const byId = new Map(spaces.flatMap((s) => s.topics.map((t) => [t.id, t] as const)))
  for (const topic of byId.values()) {
    for (const r of topic.buildsOn) {
      if (!byId.has(r)) problems.push(`${topic.file}: builds_on "${r.split('/')[1]}", but ${topic.space} has no ${r.split('/')[1]}.mdx`)
    }
    for (const r of topic.related) {
      if (!byId.has(r)) problems.push(`${topic.file}: related "${r.split('/')[1]}", but ${topic.space} has no ${r.split('/')[1]}.mdx`)
    }
    for (const [, to] of bodies.get(topic.id)!.matchAll(termLink)) {
      if (!byId.has(to)) problems.push(`${topic.file}: <Term to="${to}"> points to a topic that does not exist`)
    }
  }

  // Foundations must not loop, or the map could not suggest where to start.
  const visited = new Map<string, 'active' | 'done'>()
  const visit = (topic: TopicManifest, path: string[]) => {
    if (visited.get(topic.id) === 'done') return
    if (visited.get(topic.id) === 'active') {
      problems.push(`${topic.file}: builds_on cycle ${[...path.slice(path.indexOf(topic.id)), topic.id].join(' → ')}`)
      return
    }
    visited.set(topic.id, 'active')
    for (const r of topic.buildsOn) {
      const next = byId.get(r)
      if (next) visit(next, [...path, topic.id])
    }
    visited.set(topic.id, 'done')
  }
  for (const topic of byId.values()) visit(topic, [])

  if (problems.length) throw new CourseError(problems)

  // Related goes both ways, so a topic lists every topic related to it, whichever side wrote it down.
  for (const topic of byId.values()) {
    for (const r of topic.related) {
      const other = byId.get(r)!
      if (!other.related.includes(topic.id)) other.related.push(topic.id)
    }
  }
  return {
    title: course.data!.title,
    spaces: spaces.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id)).map(({ order: _, ...s }) => s),
  }
}
