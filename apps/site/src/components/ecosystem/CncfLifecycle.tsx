import { motion } from 'motion/react'
import { useState } from 'react'

type Stage = 'sandbox' | 'incubating' | 'graduated' | 'archived'

const STAGES: { id: Stage; title: string; means: string; enter: string }[] = [
  {
    id: 'sandbox',
    title: 'Sandbox',
    means: 'Early and experimental. Expect breaking changes. A few organisations may run it in production.',
    enter: 'Apply through the sandbox repository. The TOC reviews applications about every two months.',
  },
  {
    id: 'incubating',
    title: 'Incubating',
    means: 'Stable enough for production, with versioned APIs and real adopters the TOC has checked.',
    enter: 'Apply with self-assessed technical and governance reviews. A TOC sponsor runs due diligence, including interviews with at least three of the 5 to 7 adopters the project names.',
  },
  {
    id: 'graduated',
    title: 'Graduated',
    means: 'Mature, widely adopted and well governed. The safest bet in its area.',
    enter: 'The same process against stricter criteria, such as a third-party security review and maintainers from at least two organisations. Two weeks of public comment, then a TOC vote that needs a two-thirds majority.',
  },
  {
    id: 'archived',
    title: 'Archived',
    means: 'Inactive or no longer recommended. The CNCF stops supporting it.',
    enter: 'A project can be archived from any level when it stops being maintained.',
  },
]

interface Journey {
  name: string
  steps: { stage: Stage; date: string }[]
}

// Dates from each project's page on cncf.io.
const JOURNEYS: Journey[] = [
  { name: 'Kubernetes', steps: [{ stage: 'incubating', date: 'Mar 2016' }, { stage: 'graduated', date: 'Mar 2018' }] },
  { name: 'Prometheus', steps: [{ stage: 'incubating', date: 'May 2016' }, { stage: 'graduated', date: 'Aug 2018' }] },
  { name: 'Helm', steps: [{ stage: 'incubating', date: 'Jun 2018' }, { stage: 'graduated', date: 'May 2020' }] },
  {
    name: 'Flux',
    steps: [
      { stage: 'sandbox', date: 'Jul 2019' },
      { stage: 'incubating', date: 'Mar 2021' },
      { stage: 'graduated', date: 'Nov 2022' },
    ],
  },
  { name: 'Argo', steps: [{ stage: 'incubating', date: 'Mar 2020' }, { stage: 'graduated', date: 'Dec 2022' }] },
  { name: 'OpenTofu', steps: [{ stage: 'sandbox', date: 'Apr 2025' }] },
]

const TRACK: Stage[] = ['sandbox', 'incubating', 'graduated']

/**
 * The CNCF's maturity levels as a track, with real projects' journeys along it.
 * Lessons use it as <CncfLifecycle />.
 */
export function CncfLifecycle() {
  const [who, setWho] = useState('Flux')
  const [stage, setStage] = useState<Stage>('incubating')
  const j = JOURNEYS.find((x) => x.name === who)!
  const reached = new Map(j.steps.map((s) => [s.stage, s.date]))
  const at = j.steps[j.steps.length - 1].stage
  const info = STAGES.find((s) => s.id === stage)!

  return (
    <div className="dg eco eco-life">
      <div className="dg-segment" role="group" aria-label="Project">
        {JOURNEYS.map((x) => (
          <button key={x.name} type="button" className={who === x.name ? 'is-on' : undefined} onClick={() => setWho(x.name)}>
            {x.name}
          </button>
        ))}
      </div>

      <div className="eco-track">
        {TRACK.map((id, n) => {
          const date = reached.get(id)
          const skipped = !date && TRACK.indexOf(at) > n
          return (
            <button
              key={id}
              type="button"
              className={`eco-stage lvl-${id}${date ? ' is-reached' : ''}${at === id ? ' is-here' : ''}${stage === id ? ' is-on' : ''}`}
              onClick={() => setStage(id)}
            >
              <span className="eco-stage-dot" aria-hidden>
                {at === id && <motion.i layoutId="eco-life-marker" transition={{ type: 'spring', stiffness: 260, damping: 26 }} />}
              </span>
              <strong>{STAGES[n].title}</strong>
              <small>{date ? `${j.steps[0].stage === id ? 'joined' : 'moved up'} ${date}` : skipped ? 'skipped' : 'not yet'}</small>
            </button>
          )
        })}
        <button type="button" className={`eco-stage eco-stage-off lvl-archived${stage === 'archived' ? ' is-on' : ''}`} onClick={() => setStage('archived')}>
          <span className="eco-stage-dot" aria-hidden />
          <strong>Archived</strong>
          <small>off the track</small>
        </button>
      </div>

      <motion.div key={stage} className={`eco-panel eco-stage-info lvl-${stage}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
        <div className="eco-caption">{info.title}</div>
        <p>
          <b>What it means.</b> {info.means}
        </p>
        <p>
          <b>How a project gets here.</b> {info.enter}
        </p>
      </motion.div>
    </div>
  )
}
