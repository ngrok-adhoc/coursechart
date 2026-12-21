import { describe, expect, it } from 'vitest'
import { buildCourse, CourseError, type CourseSource, type TopicSource } from './build'

const topic = (space: string, key: string, frontmatter: object, body = ''): TopicSource => ({
  file: `spaces/${space}/${key}.mdx`,
  key,
  frontmatter,
  body,
})

const problemsOf = (source: CourseSource) => {
  try {
    buildCourse(source)
  } catch (error) {
    if (error instanceof CourseError) return error.problems
    throw error
  }
  throw new Error('expected buildCourse to fail')
}

describe('buildCourse', () => {
  it('resolves ids within each space and orders spaces', () => {
    const course = buildCourse({
      file: 'course.yaml',
      meta: { title: 'Infra' },
      spaces: [
        {
          id: 'networking',
          file: 'spaces/networking/space.yaml',
          meta: { title: 'Networking', order: 2 },
          topics: [topic('networking', 'pods', { title: 'Packets', position: [0, 0] })],
        },
        {
          id: 'kubernetes',
          file: 'spaces/kubernetes/space.yaml',
          meta: { title: 'Kubernetes', order: 1 },
          topics: [
            topic('kubernetes', 'cluster', { title: 'Cluster', position: [0, 0] }),
            topic('kubernetes', 'sidecars', { title: 'Sidecars', related: ['pods'], position: [0, 0] }),
            topic(
              'kubernetes',
              'pods',
              { title: 'Pods', builds_on: ['cluster'], position: [300, -40], sources: [{ title: 'Pods', url: 'https://kubernetes.io/docs/concepts/workloads/pods/' }] },
              '<Term to="networking/pods">x</Term>\n\n## What a *pod* is\n\n```sh\n## not a heading\n```\n\n### Detail\n\n## Lifecycle ##\n',
            ),
          ],
        },
      ],
    })
    expect(course.title).toBe('Infra')
    expect(course.spaces.map((s) => s.id)).toEqual(['kubernetes', 'networking'])
    const [cluster, sidecars, pods] = course.spaces[0].topics
    expect(pods).toMatchObject({
      id: 'kubernetes/pods',
      buildsOn: ['kubernetes/cluster'],
      related: ['kubernetes/sidecars'],
      position: { x: 300, y: -40 },
      optional: false,
      sources: [{ title: 'Pods', url: 'https://kubernetes.io/docs/concepts/workloads/pods/' }],
      sections: ['What a pod is', 'Lifecycle'],
      minutes: 1,
    })
    expect(cluster).toMatchObject({ sources: [], sections: [], related: [] })
    expect(sidecars.related).toEqual(['kubernetes/pods'])
  })

  it('reports every broken reference, cycle and typo at once', () => {
    const problems = problemsOf({
      file: 'course.yaml',
      meta: undefined,
      spaces: [
        {
          id: 'kubernetes',
          file: 'spaces/kubernetes/space.yaml',
          meta: { title: 'Kubernetes' },
          topics: [
            topic('kubernetes', 'a', { title: 'A', builds_on: ['b'], position: [0, 0] }),
            topic('kubernetes', 'b', { title: 'B', builds_on: ['a'], position: [0, 0] }),
            topic('kubernetes', 'c', { title: 'C', builds_on: ['nope', 'networking/dns'], position: [0, 0] }, 'See <Term to="networking/dns">DNS</Term>.'),
            topic('kubernetes', 'd', { title: 'D', build_on: ['a'], position: [0, 0] }),
            topic('kubernetes', 'e', {
              title: 'E',
              position: [0, 0],
              sources: [
                { title: 'Docs', url: 'https://kubernetes.io/docs/' },
                { title: 'Docs again', url: 'https://kubernetes.io/docs/' },
              ],
            }),
            topic('kubernetes', 'f', { title: 'F', position: [0, 0], sources: [{ title: 'Local', url: 'file:///etc/passwd' }] }),
            topic('kubernetes', 'g', { title: 'G', builds_on: ['a'], related: ['a', 'gone'], position: [0, 0] }),
          ],
        },
        { id: 'networking', file: 'spaces/networking/space.yaml', meta: undefined, topics: [] },
      ],
    })
    expect(problems).toHaveLength(10)
    expect(problems.join('\n')).toContain('kubernetes has no nope.mdx')
    expect(problems.join('\n')).toContain('g.mdx: "a" is in both builds_on and related')
    expect(problems.join('\n')).toContain('g.mdx: related "gone", but kubernetes has no gone.mdx')
    expect(problems.join('\n')).toContain('c.mdx: builds_on "networking/dns", but no topic has that id')
    expect(problems.join('\n')).toContain('<Term to="networking/dns"> points to a topic that does not exist')
    expect(problems.join('\n')).toContain('builds_on cycle kubernetes/a → kubernetes/b → kubernetes/a')
    expect(problems.join('\n')).toMatch(/d\.mdx: .*build_on/)
    expect(problems.join('\n')).toContain('spaces/networking/space.yaml is missing')
    expect(problems.join('\n')).toContain('e.mdx: sources lists https://kubernetes.io/docs/ twice')
    expect(problems.join('\n')).toContain('f.mdx: sources.0.url: must be an http(s) URL')
  })

  const icons = (icon: string) => (['box', 'activity', 'hourglass'].includes(icon) ? `<svg>${icon}</svg>` : undefined)

  it('resolves kinds, icons and nested groups, inheriting colour and icon from the parent', () => {
    const course = buildCourse(
      {
        file: 'course.yaml',
        meta: {},
        spaces: [
          {
            id: 'kubernetes',
            file: 'spaces/kubernetes/space.yaml',
            meta: {
              title: 'Kubernetes',
              groups: {
                workloads: { title: 'Workloads', icon: 'activity', color: '#6aa8ff' },
                pods: { title: 'Pods', parent: 'workloads' },
              },
            },
            topics: [
              topic('kubernetes', 'pods', { title: 'Pods', kind: 'landmark', icon: 'box', group: 'pods', position: [0, 0] }),
              topic('kubernetes', 'lifecycle', { title: 'Lifecycle', group: 'pods', position: [0, 0] }),
              topic('kubernetes', 'probes', { title: 'Probes', kind: 'detail', icon: 'hourglass', position: [0, 0] }),
            ],
          },
        ],
      },
      icons,
    )
    const [space] = course.spaces
    expect(space.chapters[0].groups).toEqual([
      { id: 'workloads', title: 'Workloads', icon: '<svg>activity</svg>', color: '#6aa8ff', parent: undefined },
      { id: 'pods', title: 'Pods', icon: '<svg>activity</svg>', color: '#6aa8ff', parent: 'workloads' },
    ])
    const [pods, lifecycle, probes] = space.topics
    expect(pods).toMatchObject({ kind: 'landmark', icon: '<svg>box</svg>', group: 'pods' })
    expect(lifecycle).toMatchObject({ kind: 'topic', icon: '<svg>activity</svg>', group: 'pods' })
    expect(probes).toMatchObject({ kind: 'detail', icon: '<svg>hourglass</svg>', group: undefined })
  })

  it('reports unknown icons, groups and kinds, parent loops and empty groups', () => {
    const problems = problemsOf({
      file: 'course.yaml',
      meta: {},
      spaces: [
        {
          id: 'kubernetes',
          file: 'spaces/kubernetes/space.yaml',
          meta: {
            title: 'Kubernetes',
            groups: {
              a: { title: 'A', parent: 'b' },
              b: { title: 'B', parent: 'a' },
              lonely: { title: 'Lonely', icon: 'nope' },
              orphan: { title: 'Orphan', parent: 'missing' },
              used: { title: 'Used' },
            },
          },
          topics: [
            topic('kubernetes', 'x', { title: 'X', icon: 'not-an-icon', group: 'used', position: [0, 0] }),
            topic('kubernetes', 'y', { title: 'Y', group: 'nowhere', kind: 'huge', position: [0, 0] }),
            topic('kubernetes', 'z', { title: 'Z', group: 'orphan', position: [0, 0] }),
          ],
        },
      ],
    }).join('\n')
    expect(problems).toContain('group a is its own ancestor through parent')
    expect(problems).toContain('group b is its own ancestor through parent')
    expect(problems).toContain('group lonely: icon "nope" is not a Lucide icon name')
    expect(problems).toContain('group lonely has no topics')
    expect(problems).toContain('group orphan has parent "missing", but kubernetes has no such group')
    expect(problems).toContain('x.mdx: icon "not-an-icon" is not a Lucide icon name')
    expect(problems).toMatch(/y\.mdx: kind: /)
    expect(problems).not.toContain('group used has no topics')
    expect(problems).not.toContain('group orphan has no topics')
  })

  const chapter = (space: string, id: string, meta: object | undefined, topics: TopicSource[]) => ({
    id,
    file: `spaces/${space}/${id}/chapter.yaml`,
    meta,
    topics: topics.map((t) => ({ ...t, file: `spaces/${space}/${id}/${t.key}.mdx` })),
  })

  it('splits a space into chapters without changing topic ids, and links topics across chapters and spaces', () => {
    const course = buildCourse({
      file: 'course.yaml',
      meta: {},
      spaces: [
        {
          id: 'kubernetes',
          file: 'spaces/kubernetes/space.yaml',
          meta: { title: 'Kubernetes', chapter_groups: { core: { title: 'Core' } } },
          topics: [],
          chapters: [
            chapter('kubernetes', 'storage', { title: 'Storage', group: 'core', order: 2, links: [{ topic: 'pods', position: [-200, 0] }] }, [
              topic('kubernetes', 'volumes', { title: 'Volumes', builds_on: ['pods'], related: ['networking/dns'], position: [0, 0] }, 'See <Term to="kubernetes/pods">pods</Term>.'),
            ]),
            chapter('kubernetes', 'workloads', { title: 'Workloads', group: 'core', order: 1, groups: { p: { title: 'P' } } }, [
              topic('kubernetes', 'pods', { title: 'Pods', group: 'p', position: [0, 0] }),
            ]),
            chapter(
              'kubernetes',
              'start',
              {
                title: 'Start',
                route: true,
                links: [
                  { topic: 'pods', position: [0, 0], label: 'Run something' },
                  { topic: 'networking/dns', position: [200, 0] },
                ],
              },
              [],
            ),
          ],
        },
        { id: 'networking', file: 'spaces/networking/space.yaml', meta: { title: 'Networking' }, topics: [topic('networking', 'dns', { title: 'DNS', position: [0, 0] })] },
      ],
    })
    const [kubernetes, networking] = course.spaces
    expect(kubernetes.chapterGroups).toEqual([{ id: 'core', title: 'Core' }])
    expect(kubernetes.chapters.map((c) => [c.id, c.topics])).toEqual([
      ['start', []],
      ['workloads', ['kubernetes/pods']],
      ['storage', ['kubernetes/volumes']],
    ])
    expect(kubernetes.topics.find((t) => t.id === 'kubernetes/volumes')).toMatchObject({ chapter: 'storage', buildsOn: ['kubernetes/pods'], related: ['networking/dns'] })
    expect(networking.topics[0].related).toEqual(['kubernetes/volumes'])
    expect(kubernetes.chapters[0]).toMatchObject({
      route: true,
      links: [
        { topic: 'kubernetes/pods', position: { x: 0, y: 0 }, label: 'Run something' },
        { topic: 'networking/dns', position: { x: 200, y: 0 } },
      ],
    })
    // A space without chapter folders is one chapter named after it.
    expect(networking.chapters).toMatchObject([{ id: 'networking', title: 'Networking', topics: ['networking/dns'], links: [], route: false }])
  })

  it('reports chapter problems', () => {
    const problems = problemsOf({
      file: 'course.yaml',
      meta: {},
      spaces: [
        {
          id: 'kubernetes',
          file: 'spaces/kubernetes/space.yaml',
          meta: { title: 'Kubernetes', groups: { old: { title: 'Old' } } },
          topics: [topic('kubernetes', 'loose', { title: 'Loose', position: [0, 0] })],
          chapters: [
            chapter('kubernetes', 'pods', { title: 'Pods', group: 'nope', links: [{ topic: 'gone', position: [0, 0] }, { topic: 'jobs', position: [0, 0] }] }, [
              topic('kubernetes', 'jobs', { title: 'Jobs', position: [0, 0] }),
              topic('kubernetes', 'dup', { title: 'Dup', position: [0, 0] }),
            ]),
            chapter('kubernetes', 'more', { title: 'More', route: true, links: [{ topic: 'jobs', position: [0, 0] }] }, [
              topic('kubernetes', 'pods', { title: 'Pods', position: [0, 0] }),
              topic('kubernetes', 'dup', { title: 'Dup again', position: [0, 0] }),
            ]),
            chapter('kubernetes', 'empty', undefined, [topic('kubernetes', 'x', { title: 'X', position: [0, 0] })]),
          ],
        },
      ],
    }).join('\n')
    expect(problems).toContain('loose.mdx: kubernetes has chapters, so move this topic into a chapter folder')
    expect(problems).toContain('groups belong in each chapter\'s chapter.yaml')
    expect(problems).toContain('pods/chapter.yaml: group "nope", but spaces/kubernetes/space.yaml has no chapter_groups entry nope')
    expect(problems).toContain('pods/chapter.yaml: links "kubernetes/gone", but no topic has that id')
    expect(problems).toContain('pods/chapter.yaml: links "kubernetes/jobs", which already lives in this chapter')
    expect(problems).toContain('more/chapter.yaml: a route needs at least two links')
    expect(problems).toContain('more/dup.mdx: spaces/kubernetes/pods/dup.mdx has the same file name')
    expect(problems).toContain('a chapter is also called pods')
    expect(problems).toContain('spaces/kubernetes/empty/chapter.yaml is missing')
  })
})
