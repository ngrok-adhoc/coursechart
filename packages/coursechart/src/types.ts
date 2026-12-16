import type { MotionValue } from 'motion/react'
import type { MDXComponents, MDXContent } from 'mdx/types'

export type { MDXComponents }

/**
 * Every topic can be opened at any time; the state only guides. `completed` topics are finished.
 * `next` topics are starting points (they build on nothing) or connect to something finished.
 * `further` topics don't connect to anything finished yet.
 */
export type TopicState = 'completed' | 'next' | 'further'

/**
 * How prominent a topic is on the map. `landmark` topics are the big concepts a section hangs
 * from, `topic` is an ordinary lesson, and `detail` is a narrow or offshoot topic.
 */
export type TopicKind = 'landmark' | 'topic' | 'detail'

export interface Topic {
  /** Unique across the course: `<space>/<file name>`, such as `kubernetes/pods`. */
  id: string
  space: string
  title: string
  summary: string
  /** Ids of topics in the same space that help to know first. Guidance only: every topic opens. */
  buildsOn: string[]
  /** Ids of topics in the same space that are related without either building on the other. Symmetric. */
  related: string[]
  kind: TopicKind
  /** SVG markup for the node's icon: the topic's own, or else its group's. */
  icon?: string
  /** Id of the group the topic belongs to, within its space. */
  group?: string
  optional: boolean
  /** Where the node sits on its space's map, in map pixels. */
  position: { x: number; y: number }
  /** Where the lesson's facts come from, such as the official docs, for learners to read further. */
  sources: Source[]
  /** The lesson's `##` headings, in order. */
  sections: string[]
  /** Estimated reading time. */
  minutes: number
  load: () => Promise<{ default: MDXContent }>
}

export interface Source {
  title: string
  url: string
}

export interface Space {
  id: string
  title: string
  tagline: string
  accent?: string
  /** Named sets of related topics, which the map outlines. Groups can nest. */
  groups: Group[]
  topics: Topic[]
}

export interface Group {
  /** Unique within its space. */
  id: string
  title: string
  /** SVG markup, inherited from the parent group when the group sets none. */
  icon?: string
  /** CSS colour for the outline and its topics, inherited from the parent group. Default: the space accent. */
  color?: string
  /** Id of the group this one sits inside. */
  parent?: string
}

export interface Course {
  title: string
  spaces: Space[]
}

/** The map camera: the map point at the screen centre, the zoom, and the viewport size. */
export interface Camera {
  x: MotionValue<number>
  y: MotionValue<number>
  zoom: MotionValue<number>
  width: MotionValue<number>
  height: MotionValue<number>
}

/** Props for a background component, which draws behind the map. */
export interface BackgroundProps {
  camera: Camera
  /** 0 at rest, rising to 1 during a jump between spaces. */
  warp: MotionValue<number>
  /**
   * Which half of the jump is playing: false while leaving a space and warp rises, true once the
   * next space is on screen and warp falls back to 0. Lets a background keep moving forward.
   */
  arriving: MotionValue<boolean>
  /** The current space's accent colour. */
  accent: string
}

/** Props for a node component, which draws one topic on the map. */
export interface NodeProps {
  topic: Topic
  state: TopicState
  selected: boolean
}
