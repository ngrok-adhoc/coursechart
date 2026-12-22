import { useState } from 'react'
import { EventLog, type LogEntry, Segment, useInterval } from '../workloads/ui'
import { LiveConfig, pods, TrafficStage, useTraffic } from './traffic'

type Routing = 'Service' | 'HTTPRoute'
type Build = 'healthy' | 'buggy'
type Promotion = 'manual' | 'analysis'

const STEPS = [10, 25, 50, 100]
/** Seconds each step pauses for when analysis drives the rollout. */
const PAUSE = 4
const THRESHOLD = 95

interface Sim {
  step: number
  aborted: boolean
  inStep: number
  measurements: { weight: number; rate: number; ok: number; total: number }[]
  served: { stable: number; canary: number; errors: number }
  events: LogEntry[]
  nextEvent: number
}

const fresh = (): Sim => ({ step: -1, aborted: false, inStep: 0, measurements: [], served: { stable: 0, canary: 0, errors: 0 }, events: [], nextEvent: 0 })

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 6), nextEvent: sim.nextEvent + 1 }
}

/** Pods and the canary's real share of traffic for a desired weight. */
function shape(routing: Routing, weight: number) {
  if (routing === 'Service') {
    // A Service balances across every ready pod, so the split can only be as fine as the pod count.
    const total = 10
    const canary = Math.ceil((weight * total) / 100)
    return { stable: total - canary, canary, share: canary / total }
  }
  // With weighted routing the stable stack stays at full size and the canary is scaled to match its weight, as Argo
  // Rollouts does with the Rollout's 10 replicas.
  const replicas = 10
  return { stable: weight === 100 ? 0 : replicas, canary: Math.ceil((weight * replicas) / 100), share: weight / 100 }
}

/**
 * A canary release you can run by hand or under automated analysis, routed either by a plain Service, where the split
 * follows the pod ratio, or by HTTPRoute weights. Lessons use it as <CanaryRelease />.
 */
export function CanaryRelease() {
  const [routing, setRouting] = useState<Routing>('Service')
  const [build, setBuild] = useState<Build>('healthy')
  const [promotion, setPromotion] = useState<Promotion>('analysis')
  const [sim, setSim] = useState(fresh)

  const started = sim.step >= 0
  const done = sim.step === STEPS.length - 1
  const weight = sim.aborted || !started ? 0 : STEPS[sim.step]
  const s = shape(routing, weight)
  const buggy = build === 'buggy'

  const dots = useTraffic(() => {
    const canary = Math.random() < s.share
    const ok = !(canary && buggy && Math.random() < 0.3)
    setSim((x) => ({
      ...x,
      served: {
        stable: x.served.stable + (canary ? 0 : 1),
        canary: x.served.canary + (canary ? 1 : 0),
        errors: x.served.errors + (ok ? 0 : 1),
      },
    }))
    return { from: 0, to: canary ? 1 : 0, ok }
  }, 170)

  const advance = (x: Sim): Sim => {
    const step = x.step + 1
    const next = { ...x, step, inStep: 0 }
    return log(next, step === STEPS.length - 1 ? 'setWeight 100: canary promoted, it is the new stable' : `setWeight ${STEPS[step]}: ${STEPS[step]}% of traffic to web:1.5`, step === STEPS.length - 1 ? 'good' : undefined)
  }

  useInterval(
    () =>
      setSim((x) => {
        if (x.step < 0 || x.aborted || x.step >= STEPS.length - 1) return x
        const inStep = x.inStep + 1
        if (promotion === 'manual' || inStep < PAUSE) return { ...x, inStep }
        // One measurement per step, like an AnalysisTemplate querying the canary's success rate since it started. It
        // counts the requests drawn above, and waits for the first one to reach the canary.
        const total = x.served.canary
        if (!total) return { ...x, inStep }
        const ok = total - x.served.errors
        const rate = (ok / total) * 100
        let next: Sim = { ...x, inStep, measurements: [...x.measurements, { weight: STEPS[x.step], rate, ok, total }] }
        if (rate < THRESHOLD) {
          next = log({ ...next, aborted: true }, `analysis failed: success rate ${rate.toFixed(1)}% < ${THRESHOLD}%. Rollout aborted, traffic back to stable`, 'bad')
          return next
        }
        next = log(next, `analysis passed: success rate ${rate.toFixed(1)}%`, 'good')
        return advance(next)
      }),
    1000,
  )

  const reset = (patch?: () => void) => {
    patch?.()
    setSim(fresh())
  }

  const config =
    routing === 'Service'
      ? [
          { text: '# Service web selects both tracks' },
          { text: `web-stable  replicas: ${s.stable}  web:1.4`, hot: started },
          { text: `web-canary  replicas: ${s.canary}  web:1.5`, hot: started },
        ]
      : [
          { text: '# HTTPRoute web' },
          { text: 'rules:' },
          { text: '- backendRefs:' },
          { text: '  - name: web-stable' },
          { text: `    weight: ${100 - weight}`, hot: started },
          { text: '  - name: web-canary' },
          { text: `    weight: ${weight}`, hot: started },
        ]

  const status = sim.aborted
    ? 'Degraded: rollout aborted, 100% on stable'
    : done
      ? 'Healthy: web:1.5 fully promoted'
      : started
        ? `Paused at step ${sim.step + 1} of ${STEPS.length}: ${weight}% to canary${promotion === 'analysis' ? (sim.inStep < PAUSE ? `, measuring (${PAUSE - sim.inStep}s)` : ', waiting for canary requests') : ', waiting for promote'}`
        : 'Healthy: 100% on web:1.4'

  return (
    <div className="dg ro">
      <div className="dg-controls">
        <Segment label="split by" value={routing} options={['Service', 'HTTPRoute'] as const} onChange={(v) => reset(() => setRouting(v))} />
        <Segment label="web:1.5 is" value={build} options={['healthy', 'buggy'] as const} onChange={(v) => reset(() => setBuild(v))} />
        <Segment label="promote" value={promotion} options={['manual', 'analysis'] as const} onChange={(v) => reset(() => setPromotion(v))} />
      </div>

      <ol className="ro-steps" aria-label="Rollout steps">
        {STEPS.map((w, i) => (
          <li key={w} className={sim.aborted && i === sim.step ? 'is-bad' : i < sim.step || (done && i === sim.step) ? 'is-done' : i === sim.step ? 'is-on' : undefined}>
            <span>setWeight {w}</span>
            {i < STEPS.length - 1 && <small>{promotion === 'analysis' ? `pause ${PAUSE}s + analysis` : 'pause until promote'}</small>}
          </li>
        ))}
      </ol>

      <TrafficStage
        sources={[{ label: 'web', sub: routing === 'Service' ? 'Service' : 'HTTPRoute' }]}
        lanes={[
          { tone: 'blue', title: 'web:1.4', sub: 'stable', pods: pods('s', s.stable), stats: `${sim.served.stable} requests` },
          {
            tone: 'amber',
            title: 'web:1.5',
            sub: 'canary',
            pods: pods('c', s.canary),
            bad: buggy && s.canary > 0,
            stats: `${sim.served.canary} requests${sim.served.errors ? `, ${sim.served.errors} failed` : ''}`,
          },
        ]}
        wires={[
          { from: 0, to: 0, share: 1 - s.share },
          { from: 0, to: 1, share: s.share },
        ]}
        dots={dots}
      />

      <div className="ro-split">
        <div className="ro-meter" aria-label={`${Math.round(s.share * 100)}% of traffic to canary`}>
          <span className="is-blue" style={{ flexGrow: 1 - s.share }} />
          <span className="is-amber" style={{ flexGrow: s.share }} />
        </div>
        <span className="ro-sub">
          asked for {weight}%, canary gets {Math.round(s.share * 100)}%
          {routing === 'Service' && weight > 0 && weight < 100 && Math.round(s.share * 100) !== weight ? ': the pod count rounds it' : ''}
        </span>
      </div>

      <LiveConfig lines={config} />

      {promotion === 'analysis' && (
        <div className="ro-analysis">
          <span className="dg-caption">AnalysisRun · success rate ≥ {THRESHOLD}%</span>
          <div className="ro-measures">
            {sim.measurements.map((m, i) => (
              <span key={i} className={m.rate >= THRESHOLD ? 'is-ok' : 'is-bad'}>
                {m.weight}%: {m.rate.toFixed(1)}% <small>({m.ok}/{m.total})</small>
              </span>
            ))}
            {!sim.measurements.length && <span className="ro-sub">No measurements yet</span>}
          </div>
        </div>
      )}

      <div className={`wl-status${sim.aborted ? ' is-bad' : done ? ' is-good' : ''}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl argo rollouts get rollout web</span>
        <span>{status}</span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={started} onClick={() => setSim((x) => advance({ ...x, step: -1 }))}>
          Start canary <small>image web:1.5</small>
        </button>
        <button type="button" disabled={!started || done || sim.aborted} onClick={() => setSim((x) => advance(log(x, 'promoted by hand')))}>
          Promote <small>next step</small>
        </button>
        <button type="button" className="is-bad" disabled={!started || done || sim.aborted} onClick={() => setSim((x) => log({ ...x, aborted: true }, 'aborted by hand: traffic back to stable', 'warn'))}>
          Abort
        </button>
        <button type="button" className="is-quiet" onClick={() => reset()}>
          Reset
        </button>
      </div>

      <EventLog events={sim.events} empty="Start the canary to shift traffic in steps." />
    </div>
  )
}
