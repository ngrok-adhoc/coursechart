import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import mdx from '@mdx-js/rollup'
import react from '@vitejs/plugin-react'
import rehypeShiki, { type RehypeShikiOptions } from '@shikijs/rehype'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import { createCssVariablesTheme } from 'shiki'
import type { Plugin, PluginOption } from 'vite'
import { parse as parseYaml } from 'yaml'
import { buildCourse, type CourseManifest, type CourseSource } from './content/build.ts'

const lucideIcons = path.join(path.dirname(createRequire(import.meta.url).resolve('lucide-static/package.json')), 'icons')

/**
 * Reads an icon for the course: a path ending in `.svg`, relative to the file that names it, or
 * else a Lucide icon name. Only the icons the course uses end up in the site.
 */
function readIcon(icon: string, from: string): string | undefined {
  const file = icon.endsWith('.svg') ? path.resolve(path.dirname(from), icon) : /^[a-z0-9-]+$/.test(icon) ? path.join(lucideIcons, `${icon}.svg`) : undefined
  if (!file || !fs.existsSync(file)) return undefined
  // The node sizes the icon, so drop the file's own size and class.
  return fs
    .readFileSync(file, 'utf8')
    .replace(/<!--[\s\S]*?-->|<\?xml[^>]*>/g, '')
    .replace(/<svg\b[^>]*>/, (tag) => tag.replace(/\s(width|height|class)="[^"]*"/g, ''))
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Code blocks are highlighted at build time. Token colours are `--cc-code-*` CSS variables, so
 * a course restyles code from CSS like the rest of the theme. Common languages load up front;
 * any other language Shiki bundles loads when a lesson uses it, and unknown ones render as plain text.
 */
const highlight: RehypeShikiOptions = {
  theme: createCssVariablesTheme({ name: 'coursechart', variablePrefix: '--cc-code-' }),
  langs: ['yaml', 'json', 'jsonc', 'shellscript', 'shellsession', 'go', 'toml', 'ini', 'dockerfile', 'hcl', 'nginx', 'sql', 'diff', 'javascript', 'typescript', 'python', 'rust', 'xml', 'html', 'css', 'markdown'],
  lazy: true,
  defaultLanguage: 'text',
  fallbackLanguage: 'text',
  // The lesson's code block reads the language from here to label the block.
  transformers: [{ pre(node) { node.properties['data-language'] = this.options.lang } }],
}

const VIRTUAL_ID = 'virtual:coursechart/course'
const RESOLVED_ID = `\0${VIRTUAL_ID}`

export interface CoursechartPluginOptions {
  /** The content folder, relative to the Vite root. Default: `content`. */
  content?: string
  /** Extra options for the MDX compiler, such as more remark or rehype plugins. */
  mdx?: Parameters<typeof mdx>[0]
}

/**
 * Vite plugins for a coursechart site: compiles MDX lessons and serves the course as
 * `virtual:coursechart/course`, validated when the dev server or build loads it.
 */
export function coursechart(options: CoursechartPluginOptions = {}): PluginOption[] {
  let contentDir = ''
  const content: Plugin = {
    name: 'coursechart:content',
    configResolved(config) {
      contentDir = path.resolve(config.root, options.content ?? 'content')
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID) return
      return generateModule(buildCourse(readContent(contentDir), readIcon))
    },
    configureServer(server) {
      server.watcher.add(contentDir)
      // Frontmatter shapes the map, so any content change rebuilds the course.
      const reload = (file: string) => {
        if (!file.startsWith(contentDir + path.sep)) return
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID)
        if (mod) server.moduleGraph.invalidateModule(mod)
        server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', reload).on('unlink', reload).on('change', reload)
    },
  }
  const { remarkPlugins = [], rehypePlugins = [], ...mdxOptions } = options.mdx ?? {}
  return [
    {
      enforce: 'pre',
      ...mdx({
        ...mdxOptions,
        remarkPlugins: [remarkFrontmatter, remarkGfm, ...(remarkPlugins ?? [])],
        rehypePlugins: [[rehypeShiki, highlight], ...(rehypePlugins ?? [])],
      }),
    },
    react(),
    content,
  ]
}

function readContent(dir: string): CourseSource {
  const readYaml = (file: string): unknown => {
    try {
      return parseYaml(fs.readFileSync(file, 'utf8'))
    } catch (error) {
      throw new Error(`${file}: ${(error as Error).message}`)
    }
  }
  const courseFile = path.join(dir, 'course.yaml')
  const spacesDir = path.join(dir, 'spaces')
  const readTopics = (dir: string) =>
    fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.mdx'))
      .sort()
      .map((name) => {
        const topicFile = path.join(dir, name)
        const text = fs.readFileSync(topicFile, 'utf8')
        const match = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text)
        let frontmatter: unknown
        try {
          frontmatter = match ? parseYaml(match[1]) : undefined
        } catch (error) {
          throw new Error(`${topicFile}: ${(error as Error).message}`)
        }
        return { file: topicFile, key: name.slice(0, -'.mdx'.length), frontmatter, body: match ? text.slice(match[0].length) : text }
      })
  const spaces = fs
    .readdirSync(spacesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const spaceDir = path.join(spacesDir, entry.name)
      const file = path.join(spaceDir, 'space.yaml')
      // A subfolder with a chapter.yaml or lessons is a chapter, so lessons missing their chapter.yaml are reported rather than skipped.
      const chapters = fs
        .readdirSync(spaceDir, { withFileTypes: true })
        .filter((sub) => sub.isDirectory())
        .map((sub) => {
          const chapterFile = path.join(spaceDir, sub.name, 'chapter.yaml')
          return { id: sub.name, file: chapterFile, meta: fs.existsSync(chapterFile) ? readYaml(chapterFile) : undefined, topics: readTopics(path.join(spaceDir, sub.name)) }
        })
        .filter((chapter) => chapter.meta !== undefined || chapter.topics.length > 0)
      return { id: entry.name, file, meta: fs.existsSync(file) ? readYaml(file) : undefined, topics: readTopics(spaceDir), chapters }
    })
  return { file: courseFile, meta: fs.existsSync(courseFile) ? readYaml(courseFile) : undefined, spaces }
}

function generateModule(course: CourseManifest): string {
  const spaces = course.spaces.map(({ topics, chapters, ...space }) => {
    const items = topics.map(({ file, ...topic }) => `{ ...${JSON.stringify(topic)}, load: () => import(${JSON.stringify(file)}) }`)
    // Chapters hold the same topic objects as the space, looked up by position.
    const index = new Map(topics.map((t, i) => [t.id, i]))
    const parts = chapters.map(({ topics: ids, ...chapter }) => `{ ...${JSON.stringify(chapter)}, topics: ${JSON.stringify(ids.map((id) => index.get(id)))}.map((i) => topics[i]) }`)
    return `(() => { const topics = [\n${items.join(',\n')}\n]; return { ...${JSON.stringify(space)}, topics, chapters: [\n${parts.join(',\n')}\n] } })()`
  })
  return `export default { title: ${JSON.stringify(course.title)}, spaces: [\n${spaces.join(',\n')}\n] }\n`
}
