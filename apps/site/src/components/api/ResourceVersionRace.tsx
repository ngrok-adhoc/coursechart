import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

interface Obj {
  replicas: number
  image: string
  rv: number
}
interface Msg {
  text: string
  dir: 'up' | 'down'
  tone?: 'good' | 'bad'
}
interface Side {
  copy?: Obj
  msg?: Msg
  /** Fields this client changed in its copy. */
  edits?: (keyof Obj)[]
}
interface Step {
  server: Obj
  changed?: (keyof Obj)[]
  lost?: boolean
  you: Side
  scaler: Side
  text: string
}

const start: Obj = { replicas: 3, image: 'nginx:1.27', rv: 41 }

const shared: Step[] = [
  {
    server: start,
    you: {},
    scaler: {},
    text: 'Two clients are about to change the same Deployment: you want a new image, and an autoscaler wants more replicas.',
  },
  {
    server: start,
    you: { copy: start, msg: { text: 'GET → rv 41', dir: 'down' } },
    scaler: { copy: start, msg: { text: 'GET → rv 41', dir: 'down' } },
    text: 'Both read the object. Each now holds a copy stamped with resourceVersion 41.',
  },
  {
    server: { ...start, replicas: 5, rv: 42 },
    changed: ['replicas', 'rv'],
    you: { copy: { ...start, image: 'nginx:1.28' }, edits: ['image'] },
    scaler: { copy: { ...start, replicas: 5 }, edits: ['replicas'], msg: { text: 'PUT rv 41 → 200 OK', dir: 'up', tone: 'good' } },
    text: 'The autoscaler writes first. Its copy says rv 41, which still matches the stored object, so the write succeeds and the object moves to rv 42.',
  },
]

const guarded: Step[] = [
  ...shared,
  {
    server: { ...start, replicas: 5, rv: 42 },
    you: { copy: { ...start, image: 'nginx:1.28' }, edits: ['image'], msg: { text: 'PUT rv 41 → 409 Conflict', dir: 'up', tone: 'bad' } },
    scaler: { copy: { ...start, replicas: 5, rv: 42 } },
    text: 'You write next, still holding rv 41. The stored object is at 42, so the API server refuses: 409 Conflict. Nothing was overwritten.',
  },
  {
    server: { ...start, replicas: 5, rv: 42 },
    you: { copy: { ...start, replicas: 5, image: 'nginx:1.28', rv: 42 }, edits: ['image'], msg: { text: 'GET → rv 42', dir: 'down' } },
    scaler: { copy: { ...start, replicas: 5, rv: 42 } },
    text: 'You read again, get rv 42 with 5 replicas, and reapply your image change on top of it.',
  },
  {
    server: { replicas: 5, image: 'nginx:1.28', rv: 43 },
    changed: ['image', 'rv'],
    you: { copy: { replicas: 5, image: 'nginx:1.28', rv: 43 }, msg: { text: 'PUT rv 42 → 200 OK', dir: 'up', tone: 'good' } },
    scaler: { copy: { ...start, replicas: 5, rv: 42 } },
    text: 'This time the versions match. The object keeps both changes: 5 replicas and the new image.',
  },
]

const unguarded: Step[] = [
  ...shared,
  {
    server: { replicas: 3, image: 'nginx:1.28', rv: 43 },
    changed: ['replicas', 'image', 'rv'],
    lost: true,
    you: { copy: { ...start, image: 'nginx:1.28' }, edits: ['image'], msg: { text: 'PUT, no check → 200 OK', dir: 'up', tone: 'good' } },
    scaler: { copy: { ...start, replicas: 5, rv: 42 } },
    text: 'Without the check, your full copy replaces the object. It still says 3 replicas, so the autoscaler\'s change silently vanishes. That is a lost update.',
  },
]

function Fields({ obj, changed, lost }: { obj: Obj; changed?: (keyof Obj)[]; lost?: boolean }) {
  const row = (k: keyof Obj, label: string, value: string) => (
    <div className={`rv-field${changed?.includes(k) ? (lost && k === 'replicas' ? ' is-lost' : ' is-changed') : ''}`}>
      <dt>{label}</dt>
      <motion.dd key={value} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
        {value}
      </motion.dd>
    </div>
  )
  return (
    <dl className="rv-fields">
      {row('rv', 'resourceVersion', `"${obj.rv}"`)}
      {row('replicas', 'replicas', String(obj.replicas))}
      {row('image', 'image', obj.image)}
    </dl>
  )
}

function Client({ name, side }: { name: string; side: Side }) {
  return (
    <div className="rv-client">
      <div className="rv-wire" aria-hidden={!side.msg}>
        <AnimatePresence mode="wait">
          {side.msg && (
            <motion.div
              key={side.msg.text}
              className={`rv-msg is-${side.msg.dir}${side.msg.tone ? ` is-${side.msg.tone}` : ''}`}
              initial={{ opacity: 0, y: side.msg.dir === 'up' ? 14 : -14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            >
              <span>{side.msg.dir === 'up' ? '↑' : '↓'}</span>
              {side.msg.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className={`ax-panel rv-card${side.msg?.tone === 'bad' ? ' is-bad' : ''}`}>
        <div className="ax-caption">{name}</div>
        {side.copy ? <Fields obj={side.copy} changed={side.edits} /> : <div className="rv-empty">no copy yet</div>}
      </div>
    </div>
  )
}

/**
 * Two clients update one object. Step through optimistic concurrency with resourceVersion,
 * or turn the check off and watch an update get lost. Lessons use it as <ResourceVersionRace />.
 */
export function ResourceVersionRace() {
  const [checked, setChecked] = useState(true)
  const [i, setI] = useState(0)
  const steps = checked ? guarded : unguarded
  const step = steps[Math.min(i, steps.length - 1)]
  const last = i >= steps.length - 1

  return (
    <div className="dg ax rv">
      <div className="dg-tabs" role="tablist" aria-label="Write mode">
        {[true, false].map((c) => (
          <button
            key={String(c)}
            type="button"
            role="tab"
            aria-selected={checked === c}
            className={checked === c ? 'is-on' : undefined}
            onClick={() => {
              setChecked(c)
              setI((n) => Math.min(n, 2))
            }}
          >
            {c ? 'Send resourceVersion' : 'Last write wins'}
          </button>
        ))}
      </div>

      <div className={`ax-panel rv-server${step.lost ? ' is-lost' : ''}`}>
        <div className="ax-caption">
          API server <span>Deployment web, as stored</span>
        </div>
        <Fields obj={step.server} changed={step.changed} lost={step.lost} />
      </div>

      <div className="rv-clients">
        <Client name="you · kubectl" side={step.you} />
        <Client name="autoscaler" side={step.scaler} />
      </div>

      <AnimatePresence mode="wait">
        <motion.p key={`${checked}-${i}`} className="dg-note rv-text" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {step.text}
        </motion.p>
      </AnimatePresence>

      <div className="dg-actions rv-actions">
        <button type="button" onClick={() => setI((n) => Math.max(0, n - 1))} disabled={i === 0}>
          Back
        </button>
        <button type="button" onClick={() => setI((n) => n + 1)} disabled={last}>
          Next
        </button>
        <span className="rv-dots" aria-label={`Step ${i + 1} of ${steps.length}`}>
          {steps.map((_, n) => (
            <i key={n} className={n === i ? 'is-on' : n < i ? 'is-done' : undefined} />
          ))}
        </span>
        <button type="button" className="is-quiet" onClick={() => setI(0)}>
          Start over
        </button>
      </div>
    </div>
  )
}
