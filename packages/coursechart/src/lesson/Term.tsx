import type { ReactNode } from 'react'
import { useCoursechart } from '../context'

/** A link from a lesson to a topic, in this space or another one. */
export function Term({ to, children }: { to: string; children: ReactNode }) {
  const { go, topic, course, spaceId } = useCoursechart()
  const target = topic(to)
  const space = target && target.space !== spaceId ? course.spaces.find((s) => s.id === target.space) : undefined
  return (
    <a
      className="cc-term"
      href={`#/${to}`}
      title={target ? `${target.title}: ${target.summary}` : undefined}
      onClick={(event) => {
        event.preventDefault()
        go(to)
      }}
    >
      {children}
      {space && (
        <span className="cc-term-space" style={space.accent ? { color: space.accent } : undefined}>
          {space.title} ↗
        </span>
      )}
    </a>
  )
}
