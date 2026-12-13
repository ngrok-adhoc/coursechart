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
            topic('kubernetes', 'pods', { title: 'Pods', requires: ['cluster'], position: [300, -40] }, '<Term to="networking/pods">x</Term>'),
          ],
        },
      ],
    })
    expect(course.title).toBe('Infra')
    expect(course.spaces.map((s) => s.id)).toEqual(['kubernetes', 'networking'])
    const pods = course.spaces[0].topics[1]
    expect(pods).toMatchObject({ id: 'kubernetes/pods', requires: ['kubernetes/cluster'], position: { x: 300, y: -40 }, optional: false })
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
            topic('kubernetes', 'a', { title: 'A', requires: ['b'], position: [0, 0] }),
            topic('kubernetes', 'b', { title: 'B', requires: ['a'], position: [0, 0] }),
            topic('kubernetes', 'c', { title: 'C', requires: ['nope', 'networking/dns'], position: [0, 0] }, 'See <Term to="networking/dns">DNS</Term>.'),
            topic('kubernetes', 'd', { title: 'D', require: ['a'], position: [0, 0] }),
          ],
        },
        { id: 'networking', file: 'spaces/networking/space.yaml', meta: undefined, topics: [] },
      ],
    })
    expect(problems).toHaveLength(6)
    expect(problems.join('\n')).toContain('kubernetes has no nope.mdx')
    expect(problems.join('\n')).toContain('requires "networking/dns", but requires only lists topics in the same space')
    expect(problems.join('\n')).toContain('<Term to="networking/dns"> points to a topic that does not exist')
    expect(problems.join('\n')).toContain('requirement cycle kubernetes/a → kubernetes/b → kubernetes/a')
    expect(problems.join('\n')).toMatch(/d\.mdx: .*require/)
    expect(problems.join('\n')).toContain('spaces/networking/space.yaml is missing')
  })
})
