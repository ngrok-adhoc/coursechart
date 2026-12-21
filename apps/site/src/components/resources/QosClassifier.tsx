import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

const SETTINGS = ['none', 'request', 'limit only', 'req < limit', 'req = limit'] as const
type Setting = (typeof SETTINGS)[number]

interface Spec {
  cpu: Setting
  memory: Setting
}

const VALUES = { cpu: { req: '250m', lim: '500m' }, memory: { req: '256Mi', lim: '512Mi' } }
const MEM_REQ_MI = { req: 256, lim: 512 }
const NODE_MEM_MI = 8192

/** What the API server stores once defaults apply: a limit with no request gets a request equal to the limit. */
function stored(s: Setting) {
  if (s === 'none') return { request: false, limit: false, equal: false }
  if (s === 'request') return { request: true, limit: false, equal: false }
  if (s === 'req < limit') return { request: true, limit: true, equal: false }
  return { request: true, limit: true, equal: true }
}

function yaml(name: string, spec: Spec) {
  const lines = [`- name: ${name}`]
  const req: string[] = []
  const lim: string[] = []
  for (const r of ['cpu', 'memory'] as const) {
    const s = spec[r]
    const v = VALUES[r]
    if (s === 'request' || s === 'req < limit') req.push(`${r}: ${v.req}`)
    if (s === 'req = limit') req.push(`${r}: ${v.lim}`)
    if (s === 'req < limit' || s === 'req = limit' || s === 'limit only') lim.push(`${r}: ${v.lim}`)
  }
  if (!req.length && !lim.length) return [...lines, '  # no resources']
  lines.push('  resources:')
  if (req.length) lines.push('    requests:', ...req.map((l) => `      ${l}`))
  if (lim.length) lines.push('    limits:', ...lim.map((l) => `      ${l}`))
  return lines
}

function classify(containers: Spec[]) {
  const all = containers.flatMap((c) => [stored(c.cpu), stored(c.memory)])
  if (all.every((r) => r.limit && r.equal)) return { cls: 'Guaranteed', why: 'Every container has CPU and memory limits equal to their requests.' } as const
  if (all.every((r) => !r.request && !r.limit)) return { cls: 'BestEffort', why: 'No container has any CPU or memory request or limit.' } as const
  const gap = containers.findIndex((c) => [c.cpu, c.memory].some((s) => !stored(s).equal))
  const which = gap === 0 ? 'app' : 'sidecar'
  const missing = ([containers[gap].cpu, containers[gap].memory] as Setting[]).some((s) => s === 'none' || s === 'request')
  return {
    cls: 'Burstable',
    why: missing ? `Something is set, but ${which} is missing a limit, so the pod can't be Guaranteed.` : `Something is set, but ${which} has a limit above its request.`,
  } as const
}

function oomScoreAdj(cls: string, memory: Setting) {
  if (cls === 'Guaranteed') return -997
  if (cls === 'BestEffort') return 1000
  const s = stored(memory)
  const req = !s.request ? 0 : memory === 'req = limit' || memory === 'limit only' ? MEM_REQ_MI.lim : MEM_REQ_MI.req
  return Math.min(Math.max(2, Math.round(1000 - (1000 * req) / NODE_MEM_MI)), 999)
}

/**
 * Two containers in one pod. Set what each one asks for and the pod's QoS class follows, along with the
 * oom_score_adj the kubelet gives each container. Lessons use it as <QosClassifier />.
 */
export function QosClassifier() {
  const [app, setApp] = useState<Spec>({ cpu: 'req < limit', memory: 'req = limit' })
  const [side, setSide] = useState<Spec>({ cpu: 'none', memory: 'none' })
  const { cls, why } = classify([app, side])

  const editor = (name: string, spec: Spec, set: (s: Spec) => void) => (
    <section className="res-panel res-qos-box">
      <div className="res-qos-controls">
        <header className="res-kind">container {name}</header>
        <Segment label="cpu" value={spec.cpu} options={SETTINGS} onChange={(v) => set({ ...spec, cpu: v })} />
        <Segment label="mem" value={spec.memory} options={SETTINGS} onChange={(v) => set({ ...spec, memory: v })} />
        <div className="res-oom">
          oom_score_adj <b>{oomScoreAdj(cls, spec.memory)}</b>
        </div>
      </div>
      <pre className="res-yaml">{yaml(name, spec).join('\n')}</pre>
    </section>
  )

  return (
    <div className="dg res">
      <div className="res-qos">
        {editor('app', app, setApp)}
        {editor('sidecar', side, setSide)}
      </div>
      <div className={`res-class is-${cls.toLowerCase()}`} aria-live="polite">
        <span className="res-kind">qosClass</span>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.b key={cls} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }}>
            {cls}
          </motion.b>
        </AnimatePresence>
        <span className="res-why">{why}</span>
      </div>
    </div>
  )
}
