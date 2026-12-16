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
    expect(problems.join('\n')).toContain('builds_on "networking/dns", but builds_on only lists topics in the same space')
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
    expect(space.groups).toEqual([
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
})
