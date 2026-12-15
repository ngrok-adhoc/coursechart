import type { NodeProps } from '../types'

/** The default node: a glowing core. Completed topics fill in and suggested next steps pulse. */
export function DefaultNode({ topic, state, selected }: NodeProps) {
  return (
    <div className={`cc-node cc-node--${state}${topic.optional ? ' cc-node--optional' : ''}${selected ? ' cc-node--selected' : ''}`}>
      <div className="cc-node-core">
        <svg className="cc-node-ring" viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="46" />
        </svg>
        <span className="cc-node-glyph" aria-hidden>
          {state === 'completed' ? '✓' : '◆'}
        </span>
      </div>
      <div className="cc-node-label">
        <span>{topic.title}</span>
        {topic.optional && <small>Optional</small>}
      </div>
    </div>
  )
}
