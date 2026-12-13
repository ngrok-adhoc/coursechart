import { createContext, useContext } from 'react'
import type { Course, Topic, TopicState } from './types'

export interface CoursechartContextValue {
  course: Course
  /** The topic with this id, such as `kubernetes/pods`. */
  topic: (id: string) => Topic | undefined
  /** Opens a space (`kubernetes`) or a topic (`kubernetes/pods`), warping when it is in another space. */
  go: (target: string) => void
  stateOf: (topic: Topic) => TopicState
  spaceId: string
}

export const CoursechartContext = createContext<CoursechartContextValue | null>(null)

/** Course state and navigation, for components rendered inside `<Coursechart>`. */
export function useCoursechart(): CoursechartContextValue {
  const value = useContext(CoursechartContext)
  if (!value) throw new Error('useCoursechart must be used inside <Coursechart>')
  return value
}
