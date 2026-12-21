import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useState } from 'react'
import { Segment, useInterval } from '../workloads/ui'

type BindingMode = 'Immediate' | 'WaitForFirstConsumer'
type Zone = 'a' | 'b'

interface Step {
  text: string
  tone?: 'good' | 'warn' | 'bad'
  claim: 'Pending' | 'Bound'
  disk?: Zone
  pod?: { node?: string; state: 'Pending' | 'Running' }
}

const NODES: { name: string; zone: Zone }[] = [
  { name: 'node-1', zone: 'a' },
  { name: 'node-2', zone: 'b' },
]

/** The sequence of events for one run, worked out up front so the figure can play it back. */
function script(mode: BindingMode, podZone: Zone, guess: Zone): Step[] {
  const node = NODES.find((n) => n.zone === podZone)!.name
  if (mode === 'WaitForFirstConsumer') {
    return [
      { text: 'PVC data created. WaitForFirstConsumer: waiting for first consumer to be created before binding.', claim: 'Pending' },
      { text: `Pod created. The scheduler finds that only ${node} fits the pod, and picks it.`, claim: 'Pending', pod: { state: 'Pending' } },
      { text: `The scheduler writes volume.kubernetes.io/selected-node: ${node} on the claim.`, claim: 'Pending', pod: { node, state: 'Pending' } },
      { text: `The provisioner creates the disk in zone-${podZone}, next to ${node}, and binds it.`, tone: 'good', claim: 'Bound', disk: podZone, pod: { node, state: 'Pending' } },
      { text: `The disk attaches to ${node} and the pod starts.`, tone: 'good', claim: 'Bound', disk: podZone, pod: { node, state: 'Running' } },
    ]
  }
  const first: Step[] = [
    { text: `PVC data created. Immediate: the provisioner creates a disk right away and picks zone-${guess}, knowing nothing about the pod.`, claim: 'Bound', disk: guess },
    { text: `Pod created. It can only run in zone-${podZone}, and its disk is in zone-${guess}.`, claim: 'Bound', disk: guess, pod: { state: 'Pending' } },
  ]
  if (guess === podZone) {
    return [...first, { text: `Lucky: the zones match. The pod lands on ${node} and starts. Play again and the guess may go the other way.`, tone: 'good', claim: 'Bound', disk: guess, pod: { node, state: 'Running' } }]
  }
  return [
    ...first,
    {
      text: "FailedScheduling: 0/2 nodes are available: 1 node(s) didn't match Pod's node affinity/selector, 1 node(s) had volume node affinity conflict. The pod stays Pending.",
      tone: 'bad',
      claim: 'Bound',
      disk: guess,
      pod: { state: 'Pending' },
    },
  ]
}

/**
 * Immediate versus WaitForFirstConsumer binding in a two-zone cluster, with a pod that can only run in one zone.
 * Lessons use it as <BindingModes />.
 */
export function BindingModes() {
  const [mode, setMode] = useState<BindingMode>('Immediate')
  const [podZone, setPodZone] = useState<Zone>('b')
  const [run, setRun] = useState(() => ({ steps: script('Immediate', 'b', 'a'), at: 0, id: 0 }))

  const restart = (m = mode, z = podZone) => {
    const guess: Zone = run.id === 0 && m === 'Immediate' ? (z === 'a' ? 'b' : 'a') : Math.random() < 0.5 ? 'a' : 'b'
    setRun({ steps: script(m, z, guess), at: 0, id: run.id + 1 })
  }

  useInterval(() => setRun((r) => ({ ...r, at: r.at + 1 })), run.at < run.steps.length - 1 ? 1700 : null)

  const step = run.steps[run.at]
  const shown = run.steps.slice(0, run.at + 1)

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Segment
          label="volumeBindingMode"
          value={mode}
          options={['Immediate', 'WaitForFirstConsumer'] as const}
          onChange={(m) => {
            setMode(m)
            restart(m)
          }}
        />
        <Segment
          label="pod must run in"
          value={podZone}
          options={['a', 'b'] as const}
          format={(z) => `zone-${z}`}
          onChange={(z) => {
            setPodZone(z)
            restart(mode, z)
          }}
        />
      </div>

      <LayoutGroup id={`sto-bm-${run.id}`}>
        <div className="sto-zones">
          {NODES.map((n) => (
            <section key={n.zone} className={`sto-zone${n.zone === podZone ? ' is-target' : ''}`}>
              <header>
                <span className="sto-kind">zone-{n.zone}</span>
                {n.zone === podZone && <span className="sto-tag">pod's nodeSelector</span>}
              </header>
              <div className="sto-znode">
                <span className="sto-mono">{n.name}</span>
                <div className="sto-znode-slot">
                  {step.pod?.node === n.name && (
                    <motion.div layoutId="sto-bm-pod" className={`sto-zpod is-${step.pod.state.toLowerCase()}`}>
                      <span className="sto-mono">db</span>
                      <span className="sto-small">{step.pod.state}</span>
                    </motion.div>
                  )}
                </div>
              </div>
              <div className="sto-zdisk">
                <AnimatePresence>
                  {step.disk === n.zone && (
                    <motion.div
                      className={`sto-disk is-zone${step.pod?.state === 'Running' ? ' is-good' : step.tone === 'bad' ? ' is-bad' : ''}`}
                      initial={{ opacity: 0, scale: 0.5, y: 8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <ellipse cx="12" cy="6" rx="8" ry="3" />
                        <path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6" />
                      </svg>
                      <span className="sto-mono">disk · zone-{n.zone}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </section>
          ))}
        </div>
        <div className="sto-unsched">
          <span className="sto-caption">Unscheduled</span>
          <div className="sto-znode-slot">
            {step.pod && !step.pod.node && (
              <motion.div layoutId="sto-bm-pod" className={`sto-zpod is-pending${step.tone === 'bad' ? ' is-stuck' : ''}`}>
                <span className="sto-mono">db</span>
                <span className="sto-small">Pending</span>
              </motion.div>
            )}
          </div>
          <span className={`sto-phase is-${step.claim.toLowerCase()}`}>PVC {step.claim}</span>
        </div>
      </LayoutGroup>

      <ol className="dg-events sto-timeline" aria-live="polite">
        {shown.map((s, i) => (
          <motion.li key={`${run.id}-${i}`} className={s.tone ? `is-${s.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
            <time>{i + 1}</time>
            <span>{s.text}</span>
          </motion.li>
        ))}
      </ol>

      <div className="dg-actions">
        <button type="button" onClick={() => restart()}>
          Play again
        </button>
      </div>
    </div>
  )
}
