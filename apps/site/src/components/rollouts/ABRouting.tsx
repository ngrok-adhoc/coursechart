import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment, useInterval } from '../workloads/ui'
import { LiveConfig } from './traffic'

type Rule = 'weight 50/50' | 'header match'
type Version = 'v1' | 'v2'

const USERS = [
  { name: 'ana', variant: 'a' },
  { name: 'bo', variant: 'b' },
  { name: 'chen', variant: 'a' },
  { name: 'dara', variant: 'b' },
  { name: 'eli', variant: 'a' },
  { name: 'femi', variant: 'b' },
] as const

const HISTORY = 10

interface Hit {
  id: number
  version: Version
}

const empty = () => USERS.map(() => [] as Hit[])

/**
 * The same six users under a weighted split and under a header match: weights pick a version per request, a match pins
 * each user to one. Lessons use it as <ABRouting />.
 */
export function ABRouting() {
  const [rule, setRule] = useState<Rule>('weight 50/50')
  const [hits, setHits] = useState<Hit[][]>(empty)
  const [next, setNext] = useState(0)

  useInterval(() => {
    const u = Math.floor(Math.random() * USERS.length)
    const version: Version = rule === 'header match' ? (USERS[u].variant === 'b' ? 'v2' : 'v1') : Math.random() < 0.5 ? 'v1' : 'v2'
    setHits((h) => h.map((row, i) => (i === u ? [...row, { id: next, version }].slice(-HISTORY) : row)))
    setNext((n) => n + 1)
  }, 260)

  const mixed = hits.filter((row) => row.some((h) => h.version === 'v1') && row.some((h) => h.version === 'v2')).length

  const config: { text: string; hot?: boolean }[] =
    rule === 'weight 50/50'
      ? [
          { text: '# HTTPRoute web' },
          { text: 'rules:' },
          { text: '- backendRefs:' },
          { text: '  - name: web-v1' },
          { text: '    weight: 50', hot: true },
          { text: '  - name: web-v2' },
          { text: '    weight: 50', hot: true },
        ]
      : [
          { text: '# HTTPRoute web' },
          { text: 'rules:' },
          { text: '- matches:', hot: true },
          { text: '  - headers:', hot: true },
          { text: '    - name: x-variant', hot: true },
          { text: '      value: b', hot: true },
          { text: '  backendRefs:' },
          { text: '  - name: web-v2' },
          { text: '- backendRefs:' },
          { text: '  - name: web-v1' },
        ]

  return (
    <div className="dg ro">
      <div className="dg-controls">
        <Segment
          label="HTTPRoute rule"
          value={rule}
          options={['weight 50/50', 'header match'] as const}
          onChange={(v) => {
            setRule(v)
            setHits(empty())
          }}
        />
        <span className="ro-legend">
          <span className="is-blue">v1</span>
          <span className="is-green">v2</span>
        </span>
      </div>

      <ul className="ro-users">
        {USERS.map((u, i) => {
          const row = hits[i]
          const both = row.some((h) => h.version === 'v1') && row.some((h) => h.version === 'v2')
          return (
            <li key={u.name} className={both ? 'is-mixed' : undefined}>
              <span className="ro-user">{u.name}</span>
              <span className="wl-label">x-variant: {u.variant}</span>
              <span className="ro-history" aria-label={`${u.name}: ${row.map((h) => h.version).join(', ') || 'no requests yet'}`}>
                {row.map((h) => (
                  <motion.span key={h.id} layout className={`is-${h.version === 'v1' ? 'blue' : 'green'}`} initial={{ opacity: 0, scale: 0.3 }} animate={{ opacity: 1, scale: 1 }} />
                ))}
              </span>
            </li>
          )
        })}
      </ul>

      <LiveConfig lines={config} />

      <div className={`wl-status${rule === 'header match' ? ' is-good' : mixed ? ' is-bad' : ''}`} aria-live="polite">
        <span className="wl-prompt">users who saw both versions</span>
        <span>
          {mixed} of {USERS.length}
          {rule === 'header match' ? ': every user stays on their variant' : mixed ? ': the same person flips between versions from one request to the next' : ''}
        </span>
      </div>
    </div>
  )
}
