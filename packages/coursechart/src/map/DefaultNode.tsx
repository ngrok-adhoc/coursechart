import type { NodeProps, TopicKind } from '../types'

/** Each kind's outline in a 100×100 box: landmarks are hexagons, topics circles, details diamonds. */
const shapes: Record<TopicKind, string> = {
  landmark: 'M50 3L90.7 26.5V73.5L50 97L9.3 73.5V26.5Z',
  topic: 'M50 4A46 46 0 1 1 50 96A46 46 0 1 1 50 4Z',
  detail: 'M50 5L95 50L50 95L5 50Z',
}

/**
 * The default node: a glowing shape for its kind with the topic's icon. Finished topics fill in,
 * next steps pulse, and further ones rest dimmer until hovered.
 */
export function DefaultNode({ topic, state, selected }: NodeProps) {
  const shape = shapes[topic.kind]
  return (
    <div className={`cc-node cc-node--${topic.kind} cc-node--${state}${topic.optional ? ' cc-node--optional' : ''}${selected ? ' cc-node--selected' : ''}`}>
      <div className="cc-node-core">
        <svg className="cc-node-shape" viewBox="0 0 100 100" aria-hidden>
          <path className="cc-node-pulse" d={shape} />
          <path className="cc-node-ring" d={shape} />
          <path className="cc-node-body" d={shape} />
        </svg>
        {topic.icon ? (
          <span className="cc-node-icon" aria-hidden dangerouslySetInnerHTML={{ __html: topic.icon }} />
        ) : (
          <span className="cc-node-glyph" aria-hidden>
            {state === 'completed' ? '✓' : state === 'next' ? '◆' : '◇'}
          </span>
        )}
      </div>
      <div className="cc-node-label">
        <span>{topic.title}</span>
        {topic.optional && <small>Optional</small>}
      </div>
    </div>
  )
}
