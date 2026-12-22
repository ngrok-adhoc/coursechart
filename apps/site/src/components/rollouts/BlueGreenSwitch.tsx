import { useEffect, useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'
import { LiveConfig, pods, TrafficStage, useTraffic } from './traffic'

type Color = 'blue' | 'green'
type Build = 'healthy' | 'buggy'
type Stack = 'none' | 'starting' | 'ready'

const REPLICAS = 4
const SCALE_DOWN_DELAY = 30

interface Sim {
  green: Stack
  blue: Stack
  active: Color
  /** Seconds left before the idle stack is scaled down, or null when no scale-down is pending. */
  countdown: number | null
  served: Record<Color, { users: number; testers: number; errors: number }>
  events: LogEntry[]
  nextEvent: number
}

const fresh = (): Sim => ({
  green: 'none',
  blue: 'ready',
  active: 'blue',
  countdown: null,
  served: { blue: { users: 0, testers: 0, errors: 0 }, green: { users: 0, testers: 0, errors: 0 } },
  events: [],
  nextEvent: 0,
})

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

/**
 * Two full copies of an app behind one Service, with traffic moved from blue to green by flipping the Service's selector,
 * and a preview Service for testing green first. Lessons use it as <BlueGreenSwitch />.
 */
export function BlueGreenSwitch() {
  const [build, setBuild] = useState<Build>('healthy')
  const [sim, setSim] = useState(fresh)
  const [tick, setTick] = useState(0)

  // The preview Service always points at the newest stack.
  const preview: Color = sim.green !== 'none' ? 'green' : 'blue'
  const failing = (c: Color) => c === 'green' && build === 'buggy'
  const idle: Color = sim.active === 'blue' ? 'green' : 'blue'

  const dots = useTraffic(() => {
    setTick((t) => t + 1)
    const tester = tick % 4 === 0
    const target = tester ? preview : sim.active
    if (sim[target] !== 'ready') return null
    const ok = !(failing(target) && Math.random() < 0.35)
    setSim((x) => {
      const c = x.served[target]
      return { ...x, served: { ...x.served, [target]: { users: c.users + (tester ? 0 : 1), testers: c.testers + (tester ? 1 : 0), errors: c.errors + (ok ? 0 : 1) } } }
    })
    return { from: tester ? 1 : 0, to: target === 'blue' ? 0 : 1, ok }
  }, 190)

  useEffect(() => {
    if (sim.green !== 'starting') return
    const id = window.setTimeout(() => setSim((x) => log({ ...x, green: 'ready' }, `green ReplicaSet ${REPLICAS}/${REPLICAS} ready, reachable on web-preview`)), 1600)
    return () => window.clearTimeout(id)
  }, [sim.green])

  // The scale-down delay runs 2.5 times faster than real seconds, which leaves time to read it and roll back.
  useInterval(
    () =>
      setSim((x) => {
        if (x.countdown === null) return x
        const left = x.countdown - 1
        if (left > 0) return { ...x, countdown: left }
        const gone: Color = x.active === 'blue' ? 'green' : 'blue'
        return log({ ...x, countdown: null, [gone]: 'none' }, `scaleDownDelaySeconds passed: ${gone} scaled to 0`)
      }),
    sim.countdown === null ? null : 400,
  )

  const deploy = () => setSim((x) => log({ ...x, green: 'starting' }, 'new template: green ReplicaSet created next to blue, preview Service points at it'))
  const switchTo = (c: Color) =>
    setSim((x) =>
      log(
        { ...x, active: c, countdown: SCALE_DOWN_DELAY },
        c === 'green' ? 'promoted: Service web selector now version: green' : 'rolled back: Service web selector back to version: blue',
        c === 'green' ? 'good' : 'warn',
      ),
    )

  const counts = (c: Color) => {
    const n = sim.served[c]
    return `${n.users} user, ${n.testers} test requests${n.errors ? `, ${n.errors} failed` : ''}`
  }
  const running = (sim.blue !== 'none' ? REPLICAS : 0) + (sim.green !== 'none' ? REPLICAS : 0)
  const canSwitch = sim[idle] === 'ready'

  return (
    <div className="dg ro">
      <div className="dg-controls">
        <Segment
          label="green build is"
          value={build}
          options={['healthy', 'buggy'] as const}
          onChange={(v) => {
            setBuild(v)
            setSim(fresh())
          }}
        />
        <span className="wl-muted ro-podcount">
          {running} pods running{running > REPLICAS ? `, ${running / REPLICAS}× what the app needs` : ''}
        </span>
      </div>

      <TrafficStage
        sources={[
          { label: 'web', sub: 'users' },
          { label: 'web-preview', sub: 'testers' },
        ]}
        lanes={[
          {
            tone: 'blue',
            title: 'blue',
            sub: 'web:1.4',
            pods: pods('b', sim.blue === 'none' ? 0 : REPLICAS),
            tags: [...(sim.active === 'blue' ? ['active'] : []), ...(preview === 'blue' ? ['preview'] : [])],
            stats: counts('blue'),
          },
          {
            tone: 'green',
            title: 'green',
            sub: 'web:1.5',
            pods: pods('g', sim.green === 'none' ? 0 : REPLICAS, sim.green === 'starting' ? 'starting' : 'ready'),
            tags: [...(sim.active === 'green' ? ['active'] : []), ...(preview === 'green' ? ['preview'] : [])],
            bad: failing('green') && sim.green === 'ready',
            stats: counts('green'),
          },
        ]}
        wires={[
          { from: 0, to: sim.active === 'blue' ? 0 : 1, share: 1 },
          { from: 0, to: sim.active === 'blue' ? 1 : 0, share: 0 },
          { from: 1, to: preview === 'blue' ? 0 : 1, share: 0.4 },
        ]}
        dots={dots}
      />

      <LiveConfig
        lines={[
          { text: '# Service selectors, both with app: web' },
          { text: `web:          version: ${sim.active}`, hot: true },
          { text: `web-preview:  version: ${preview}`, hot: true },
        ]}
      />

      <div className={`wl-status${failing(sim.active) ? ' is-bad' : sim.active === 'green' ? ' is-good' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ curl https://web.example.com/version</span>
        <span>
          {sim.active === 'blue' ? 'web:1.4' : 'web:1.5'}
          {failing(sim.active) ? ', with errors for real users' : ''}
          {sim.countdown !== null && sim[idle] !== 'none' ? ` · ${idle} kept warm for rollback, scaling down in ${Math.max(sim.countdown, 0)}s` : ''}
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={sim.green !== 'none' || sim.active === 'green'} onClick={deploy}>
          Deploy green <small>web:1.5</small>
        </button>
        <button type="button" disabled={sim.active !== 'blue' || !canSwitch} onClick={() => switchTo('green')}>
          Switch to green <small>patch selector</small>
        </button>
        <button type="button" className="is-bad" disabled={sim.active !== 'green' || !canSwitch} onClick={() => switchTo('blue')}>
          Roll back to blue
        </button>
        <button type="button" className="is-quiet" onClick={() => setSim(fresh())}>
          Reset
        </button>
      </div>

      <EventLog events={sim.events} empty="Deploy green to bring up the new version next to blue." />
    </div>
  )
}
