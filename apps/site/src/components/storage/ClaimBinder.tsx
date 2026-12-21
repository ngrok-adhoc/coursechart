import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useState } from 'react'
import { EventLog, type LogEntry, Segment, suffix } from '../workloads/ui'

type Mode = 'RWO' | 'RWX'
type Klass = '""' | 'standard'
type Phase = 'Available' | 'Bound' | 'Released'

interface PV {
  name: string
  size: number
  modes: Mode[]
  klass: Klass
  policy: 'Retain' | 'Delete'
  phase: Phase
  claim?: string
  dynamic?: boolean
}

interface Claim {
  name: string
  size: number
  mode: Mode
  klass: Klass
  volume?: string
}

interface Sim {
  pvs: PV[]
  claims: Claim[]
  next: number
  /** Why each PV was or wasn't picked for the last claim the controller looked at. */
  verdicts: Record<string, string>
  events: LogEntry[]
  nextEvent: number
}

const SIZES = [2, 8, 20, 100] as const

function initial(): Sim {
  return {
    pvs: [
      { name: 'pv-small', size: 5, modes: ['RWO'], klass: '""', policy: 'Retain', phase: 'Available' },
      { name: 'pv-medium', size: 10, modes: ['RWO'], klass: '""', policy: 'Retain', phase: 'Available' },
      { name: 'pv-nfs', size: 50, modes: ['RWO', 'RWX'], klass: '""', policy: 'Retain', phase: 'Available' },
    ],
    claims: [],
    next: 1,
    verdicts: {},
    events: [],
    nextEvent: 0,
  }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 5), nextEvent: sim.nextEvent + 1 }
}

/** Why a PV can't satisfy a claim, or null when it can. */
function mismatch(pv: PV, c: Claim) {
  if (pv.phase === 'Bound') return `bound to ${pv.claim}`
  if (pv.phase === 'Released') return 'Released: old data still on it'
  if (pv.klass !== c.klass) return `class ${pv.klass}, not ${c.klass}`
  if (!pv.modes.includes(c.mode)) return `no ${c.mode}`
  if (pv.size < c.size) return `${pv.size}Gi < ${c.size}Gi`
  return null
}

/** The PV controller's binding pass for one claim: the smallest matching PV wins; otherwise the class's provisioner makes one. */
function bind(sim: Sim, claim: Claim): Sim {
  const verdicts: Record<string, string> = {}
  const fits = sim.pvs.filter((pv) => {
    const why = mismatch(pv, claim)
    verdicts[pv.name] = why ?? 'fits'
    return !why
  })
  const best = [...fits].sort((a, b) => a.size - b.size)[0]
  if (best) {
    verdicts[best.name] = fits.length > 1 ? 'fits, smallest' : 'fits'
    const pvs = sim.pvs.map((pv) => (pv === best ? { ...pv, phase: 'Bound' as const, claim: claim.name } : pv))
    const claims = sim.claims.map((c) => (c.name === claim.name ? { ...c, volume: best.name } : c))
    return log({ ...sim, pvs, claims, verdicts }, `Bound ${claim.name} to ${best.name} (${best.size}Gi for a ${claim.size}Gi request)`, 'good')
  }
  if (claim.klass === 'standard') {
    const pv: PV = { name: `pvc-${suffix(8)}`, size: claim.size, modes: [claim.mode], klass: 'standard', policy: 'Delete', phase: 'Bound', claim: claim.name, dynamic: true }
    if (claim.mode === 'RWX') {
      return log({ ...sim, verdicts }, `ProvisioningFailed: the standard class makes block disks, which can't be ReadWriteMany. ${claim.name} stays Pending`, 'bad')
    }
    const claims = sim.claims.map((c) => (c.name === claim.name ? { ...c, volume: pv.name } : c))
    return log({ ...sim, pvs: [...sim.pvs, pv], claims, verdicts }, `No PV fits, so the standard provisioner created ${pv.name} (${pv.size}Gi) and bound it`, 'good')
  }
  return log({ ...sim, verdicts }, `${claim.name}: no persistent volumes available for this claim and no storage class is set`, 'warn')
}

/**
 * A PersistentVolume pool and the claims that bind to it. Make claims of different sizes, modes and classes, see which
 * volume the controller picks and why, and delete claims to watch the reclaim policy act. Lessons use it as <ClaimBinder />.
 */
export function ClaimBinder() {
  const [size, setSize] = useState<(typeof SIZES)[number]>(8)
  const [mode, setMode] = useState<Mode>('RWO')
  const [klass, setKlass] = useState<Klass>('""')
  const [sim, setSim] = useState(initial)

  const create = () =>
    setSim((s) => {
      const claim: Claim = { name: `claim-${s.next}`, size, mode, klass }
      const withClaim = log({ ...s, claims: [...s.claims, claim], next: s.next + 1 }, `Created ${claim.name}: ${size}Gi, ${mode}, storageClassName ${klass}`)
      return bind(withClaim, claim)
    })

  const remove = (name: string) =>
    setSim((s) => {
      const claim = s.claims.find((c) => c.name === name)!
      let next: Sim = log({ ...s, claims: s.claims.filter((c) => c.name !== name), verdicts: {} }, `Deleted ${name}`)
      const pv = s.pvs.find((p) => p.name === claim.volume)
      if (pv?.policy === 'Delete') next = log({ ...next, pvs: next.pvs.filter((p) => p !== pv) }, `${pv.name} has reclaimPolicy Delete: the PV and its disk are deleted`, 'bad')
      else if (pv) next = log({ ...next, pvs: next.pvs.map((p) => (p === pv ? { ...p, phase: 'Released' as const } : p)) }, `${pv.name} has reclaimPolicy Retain: Released, data kept for an admin`, 'warn')
      // A pending claim may fit now that something changed; give each one another pass.
      for (const c of next.claims.filter((c) => !c.volume)) next = bind(next, c)
      return next
    })

  const recycle = (name: string) =>
    setSim((s) => {
      let next = log({ ...s, pvs: s.pvs.map((p) => (p.name === name ? { ...p, phase: 'Available' as const, claim: undefined } : p)), verdicts: {} }, `Admin wiped ${name} and cleared its claimRef: Available again`)
      for (const c of next.claims.filter((c) => !c.volume)) next = bind(next, c)
      return next
    })

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Segment label="storage" value={size} options={SIZES} onChange={setSize} format={(n) => `${n}Gi`} />
        <Segment label="accessModes" value={mode} options={['RWO', 'RWX'] as const} onChange={setMode} />
        <Segment label="storageClassName" value={klass} options={['""', 'standard'] as const} onChange={setKlass} />
      </div>

      <LayoutGroup>
        <div className="sto-bind">
          <section className="sto-col">
            <div className="sto-caption">PersistentVolumeClaims · namespace default</div>
            <AnimatePresence initial={false} mode="popLayout">
              {sim.claims.map((c) => (
                <motion.div
                  key={c.name}
                  layout
                  className={`sto-obj sto-claim${c.volume ? ' is-bound' : ' is-pending'}`}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                >
                  <div className="sto-obj-head">
                    <span className="sto-mono">{c.name}</span>
                    <span className={`sto-phase is-${c.volume ? 'bound' : 'pending'}`}>{c.volume ? 'Bound' : 'Pending'}</span>
                  </div>
                  <div className="sto-obj-meta">
                    {c.size}Gi · {c.mode} · {c.klass}
                    {c.volume && <span className="sto-arrow"> → {c.volume}</span>}
                  </div>
                  <button type="button" className="sto-x" aria-label={`Delete ${c.name}`} onClick={() => remove(c.name)}>
                    delete
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
            {!sim.claims.length && <p className="sto-empty-note">No claims yet.</p>}
            <div className="dg-actions">
              <button type="button" disabled={sim.claims.length >= 4} onClick={create}>
                Create claim <small>{size}Gi {mode}</small>
              </button>
            </div>
          </section>

          <section className="sto-col">
            <div className="sto-caption">PersistentVolumes · cluster-wide</div>
            <AnimatePresence initial={false} mode="popLayout">
              {sim.pvs.map((pv) => {
                const verdict = sim.verdicts[pv.name]
                return (
                  <motion.div
                    key={pv.name}
                    layout
                    className={`sto-obj sto-pv is-${pv.phase.toLowerCase()}${verdict?.startsWith('fits') ? ' is-pick' : ''}`}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, scale: 0.9, filter: 'blur(3px)' }}
                  >
                    <div className="sto-obj-head">
                      <span className="sto-mono">{pv.name}</span>
                      <span className={`sto-phase is-${pv.phase.toLowerCase()}`}>{pv.phase}</span>
                    </div>
                    <div className="sto-obj-meta">
                      {pv.size}Gi · {pv.modes.join(',')} · {pv.klass} · {pv.policy}
                      {pv.dynamic && <span className="sto-tag is-accent">dynamic</span>}
                    </div>
                    {verdict && <div className={`sto-verdict${verdict.startsWith('fits') ? ' is-ok' : ''}`}>{verdict}</div>}
                    {pv.phase === 'Released' && (
                      <button type="button" className="sto-x" onClick={() => recycle(pv.name)}>
                        wipe &amp; free
                      </button>
                    )}
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </section>
        </div>
      </LayoutGroup>

      <EventLog events={sim.events} empty="Create a claim. The controller looks for the smallest volume that fits." />
    </div>
  )
}
