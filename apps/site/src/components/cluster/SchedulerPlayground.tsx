import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { YamlView } from './YamlView'

type Effect = 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute'

interface NodeDef {
  name: string
  zone: string
  labels: [string, string][]
  taint: { key: string; value: string; effect: Effect }
}

const NODES: NodeDef[] = [
  {
    name: 'node-1',
    zone: 'a',
    labels: [
      ['zone', 'a'],
      ['disktype', 'ssd'],
    ],
    taint: { key: 'dedicated', value: 'db', effect: 'NoSchedule' },
  },
  {
    name: 'node-2',
    zone: 'a',
    labels: [
      ['zone', 'a'],
      ['gpu', 'true'],
    ],
    taint: { key: 'gpu', value: 'true', effect: 'NoSchedule' },
  },
  {
    name: 'node-3',
    zone: 'b',
    labels: [
      ['zone', 'b'],
      ['disktype', 'ssd'],
    ],
    taint: { key: 'spot', value: 'true', effect: 'PreferNoSchedule' },
  },
  {
    name: 'node-4',
    zone: 'b',
    labels: [
      ['zone', 'b'],
      ['disktype', 'hdd'],
    ],
    taint: { key: 'maintenance', value: 'true', effect: 'NoExecute' },
  },
]

const DEFAULT_TAINTS: Record<string, boolean> = { 'node-1': false, 'node-2': true, 'node-3': false, 'node-4': false }

interface Template {
  tolerations: string[]
  nodeSelector: '' | 'disktype' | 'gpu'
  required: '' | 'zone-a' | 'not-hdd'
  preferred: '' | 'zone-b' | 'ssd'
  anti: '' | 'hostname' | 'zone'
}

const EMPTY: Template = { tolerations: [], nodeSelector: '', required: '', preferred: '', anti: '' }

const SELECTORS = { disktype: ['disktype', 'ssd'], gpu: ['gpu', 'true'] } as const
const PREFERRED = { 'zone-b': { key: 'zone', value: 'b', weight: 80 }, ssd: { key: 'disktype', value: 'ssd', weight: 30 } } as const

interface Pod {
  id: number
  name: string
  node: string | null
  tpl: Template
  /** Why the last scheduling attempt failed, as the scheduler reports it. */
  why?: string
  evicting?: boolean
}

type Verdict = { ok: true; parts: { label: string; value: number }[]; total: number } | { ok: false; short: string; reason: string }

interface Run {
  podId: number
  stage: 'filter' | 'score' | 'bind' | 'done'
  verdicts: Record<string, Verdict>
  winner: string | null
}

const has = (n: NodeDef, key: string, value: string) => n.labels.some(([k, v]) => k === key && v === value)

function judge(node: NodeDef, tpl: Template, taints: Record<string, boolean>, pods: Pod[]): Verdict {
  const t = node.taint
  const tainted = taints[node.name]
  // Filters, in the order kube-scheduler's plugins run them: TaintToleration, NodeAffinity, InterPodAffinity.
  if (tainted && t.effect !== 'PreferNoSchedule' && !tpl.tolerations.includes(t.key)) {
    return { ok: false, short: `taint ${t.key}:${t.effect}`, reason: `had untolerated taint {${t.key}: ${t.value}}` }
  }
  if (tpl.nodeSelector) {
    const [k, v] = SELECTORS[tpl.nodeSelector]
    if (!has(node, k, v)) return { ok: false, short: `nodeSelector ${k}=${v}`, reason: "didn't match Pod's node affinity/selector" }
  }
  if (tpl.required === 'zone-a' && !has(node, 'zone', 'a')) return { ok: false, short: 'affinity zone In [a]', reason: "didn't match Pod's node affinity/selector" }
  if (tpl.required === 'not-hdd' && has(node, 'disktype', 'hdd')) return { ok: false, short: 'affinity disktype NotIn [hdd]', reason: "didn't match Pod's node affinity/selector" }
  const here = pods.filter((p) => p.node === node.name && !p.evicting)
  if (tpl.anti === 'hostname' && here.length) return { ok: false, short: 'a web pod is already here', reason: "didn't match pod anti-affinity rules" }

  const parts: { label: string; value: number }[] = [{ label: 'spread', value: Math.max(0, 40 - 20 * here.length) }]
  if (tpl.preferred) {
    const p = PREFERRED[tpl.preferred]
    if (has(node, p.key, p.value)) parts.push({ label: 'preferred', value: p.weight })
  }
  if (tpl.anti === 'zone') {
    const sameZone = pods.some((p) => !p.evicting && p.node && NODES.find((n) => n.name === p.node)?.zone === node.zone)
    if (sameZone) parts.push({ label: 'anti-affinity', value: -100 })
  }
  if (tainted && t.effect === 'PreferNoSchedule' && !tpl.tolerations.includes(t.key)) parts.push({ label: 'soft taint', value: -50 })
  return { ok: true, parts, total: parts.reduce((s, p) => s + p.value, 0) }
}

/** The message kube-scheduler records on a pod it can't place, such as "0/4 nodes are available: ...". */
function unschedulable(verdicts: Record<string, Verdict>) {
  const counts = new Map<string, number>()
  for (const v of Object.values(verdicts)) if (!v.ok) counts.set(v.reason, (counts.get(v.reason) ?? 0) + 1)
  const reasons = [...counts].map(([r, n]) => `${n} node(s) ${r}`).sort()
  return `0/${NODES.length} nodes are available: ${reasons.join(', ')}.`
}

function templateYaml(tpl: Template) {
  const lines = ['spec:']
  if (tpl.nodeSelector) {
    const [k, v] = SELECTORS[tpl.nodeSelector]
    lines.push('  nodeSelector:', `    ${k}: "${v}"`)
  }
  if (tpl.tolerations.length) {
    lines.push('  tolerations:')
    for (const key of tpl.tolerations) {
      const effect = NODES.find((n) => n.taint.key === key)!.taint.effect
      lines.push(`    - key: ${key}`, '      operator: Exists', `      effect: ${effect}`)
    }
  }
  if (tpl.required || tpl.preferred || tpl.anti) lines.push('  affinity:')
  if (tpl.required || tpl.preferred) lines.push('    nodeAffinity:')
  if (tpl.required) {
    const [key, op, value] = tpl.required === 'zone-a' ? ['zone', 'In', 'a'] : ['disktype', 'NotIn', 'hdd']
    lines.push(
      '      requiredDuringSchedulingIgnoredDuringExecution:',
      '        nodeSelectorTerms:',
      '          - matchExpressions:',
      `              - key: ${key}`,
      `                operator: ${op}`,
      `                values: [${value}]`,
    )
  }
  if (tpl.preferred) {
    const p = PREFERRED[tpl.preferred]
    lines.push(
      '      preferredDuringSchedulingIgnoredDuringExecution:',
      `        - weight: ${p.weight}`,
      '          preference:',
      '            matchExpressions:',
      `              - key: ${p.key}`,
      '                operator: In',
      `                values: [${p.value}]`,
    )
  }
  if (tpl.anti === 'hostname') {
    lines.push(
      '    podAntiAffinity:',
      '      requiredDuringSchedulingIgnoredDuringExecution:',
      '        - labelSelector:',
      '            matchLabels: { app: web }',
      '          topologyKey: kubernetes.io/hostname',
    )
  }
  if (tpl.anti === 'zone') {
    lines.push(
      '    podAntiAffinity:',
      '      preferredDuringSchedulingIgnoredDuringExecution:',
      '        - weight: 100',
      '          podAffinityTerm:',
      '            labelSelector:',
      '              matchLabels: { app: web }',
      '            topologyKey: zone',
    )
  }
  if (lines.length === 1) lines.push('  # no placement rules: any node will do')
  return lines.join('\n')
}

const STAGES = ['Queue', 'Filter', 'Score', 'Bind'] as const
const STAGE_MS = { filter: 1400, score: 1500, bind: 650, done: 0 }

/**
 * A four-node cluster and a pod template. Add taints, tolerations, a nodeSelector, node affinity and pod
 * anti-affinity, then schedule pods one at a time and watch the scheduler filter and score each node.
 */
export function SchedulerPlayground() {
  const [tpl, setTpl] = useState<Template>(EMPTY)
  const [taints, setTaints] = useState(DEFAULT_TAINTS)
  const [pods, setPods] = useState<Pod[]>([])
  const [queue, setQueue] = useState<number[]>([])
  const [run, setRun] = useState<Run | null>(null)
  const [note, setNote] = useState<{ text: string; tone?: 'good' | 'bad' | 'warn' }>({
    text: 'Add a pod to watch the scheduler place it. Then change the rules and add more.',
  })
  const nextId = useRef(1)
  const timers = useRef<number[]>([])
  const podsRef = useRef(pods)
  podsRef.current = pods

  const newPod = (template: Template): Pod => {
    const id = nextId.current++
    return { id, name: `web-${id}`, node: null, tpl: template }
  }

  const add = () => {
    if (pods.length >= 12) return
    const pod = newPod(tpl)
    setPods((list) => [...list, pod])
    setQueue((q) => [...q, pod.id])
  }

  const reset = () => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    nextId.current = 1
    setPods([])
    setQueue([])
    setRun(null)
    setTpl(EMPTY)
    setTaints(DEFAULT_TAINTS)
    setNote({ text: 'Back to an empty cluster.' })
  }

  // Start the next scheduling attempt, or move the current one to its next stage.
  useEffect(() => {
    if (!run || run.stage === 'done') {
      const id = queue[0]
      if (id === undefined) return
      const pod = podsRef.current.find((p) => p.id === id)
      if (!pod) {
        setQueue((q) => q.slice(1))
        return
      }
      const others = podsRef.current.filter((p) => p.id !== id)
      const verdicts = Object.fromEntries(NODES.map((n) => [n.name, judge(n, pod.tpl, taints, others)]))
      const fit = NODES.filter((n) => verdicts[n.name].ok)
      setRun({ podId: id, stage: 'filter', verdicts, winner: null })
      setNote({ text: `Filter: ${fit.length} of ${NODES.length} nodes can run ${pod.name}.`, tone: fit.length ? undefined : 'bad' })
      return
    }
    const timer = window.setTimeout(() => {
      const pod = podsRef.current.find((p) => p.id === run.podId)
      if (run.stage === 'filter') {
        const fit = NODES.filter((n) => run.verdicts[n.name].ok)
        if (!fit.length || !pod) {
          const why = unschedulable(run.verdicts)
          setPods((list) => list.map((p) => (p.id === run.podId ? { ...p, why } : p)))
          setNote({ text: `${pod?.name} stays Pending. ${why}`, tone: 'bad' })
          setQueue((q) => q.slice(1))
          setRun({ ...run, stage: 'done' })
          return
        }
        const best = Math.max(...fit.map((n) => (run.verdicts[n.name] as { total: number }).total))
        const top = fit.filter((n) => (run.verdicts[n.name] as { total: number }).total === best)
        const winner = top[Math.floor(Math.random() * top.length)].name
        setRun({ ...run, stage: 'score', winner })
        setNote({ text: top.length > 1 ? `Score: ${top.length} nodes tie at ${best}, so the scheduler picks one at random: ${winner}.` : `Score: ${winner} scores highest with ${best}.` })
      } else if (run.stage === 'score') {
        setRun({ ...run, stage: 'bind' })
        setPods((list) => list.map((p) => (p.id === run.podId ? { ...p, node: run.winner, why: undefined } : p)))
        setNote({ text: `Bind: ${pod?.name} is bound to ${run.winner}. Its kubelet starts the containers.`, tone: 'good' })
      } else {
        setQueue((q) => q.slice(1))
        setRun({ ...run, stage: 'done' })
      }
    }, STAGE_MS[run.stage])
    return () => clearTimeout(timer)
  }, [run, queue, taints])

  const toggleTaint = (node: NodeDef) => {
    const on = !taints[node.name]
    const next = { ...taints, [node.name]: on }
    setTaints(next)
    // The scheduler retries pods it couldn't place when the cluster changes.
    const retry = pods.filter((p) => !p.node && p.why).map((p) => p.id)
    if (on && node.taint.effect === 'NoExecute') {
      const victims = pods.filter((p) => p.node === node.name && !p.tpl.tolerations.includes(node.taint.key))
      if (victims.length) {
        setPods((list) => list.map((p) => (victims.includes(p) ? { ...p, evicting: true } : p)))
        setNote({ text: `NoExecute: ${victims.map((v) => v.name).join(', ')} don't tolerate the taint, so they are evicted. The Deployment replaces them.`, tone: 'warn' })
        timers.current.push(
          window.setTimeout(() => {
            const replacements = victims.map(() => newPod(tpl))
            setPods((list) => [...list.filter((p) => !victims.some((v) => v.id === p.id)), ...replacements])
            setQueue((q) => [...q, ...retry.filter((id) => !q.includes(id)), ...replacements.map((r) => r.id)])
          }, 1100),
        )
        return
      }
    }
    if (retry.length) setQueue((q) => [...q, ...retry.filter((id) => !q.includes(id))])
    setNote({ text: `${on ? 'Tainted' : 'Untainted'} ${node.name}${on && node.taint.effect === 'NoSchedule' ? '. Pods already there stay: NoSchedule only affects new pods.' : '.'}` })
  }

  const update = (patch: Partial<Template>) => setTpl((t) => ({ ...t, ...patch }))
  const toggleToleration = (key: string) => update({ tolerations: tpl.tolerations.includes(key) ? tpl.tolerations.filter((k) => k !== key) : [...tpl.tolerations, key] })

  const stageIndex = !run || run.stage === 'done' ? (queue.length ? 0 : -1) : STAGES.indexOf(run.stage === 'filter' ? 'Filter' : run.stage === 'score' ? 'Score' : 'Bind')
  const queued = pods.filter((p) => !p.node)
  const runningPod = run && run.stage !== 'done' ? pods.find((p) => p.id === run.podId) : undefined

  return (
    <div className="dg cl cl-sched">
      <div className="cl-sched-top">
        <section className="cl-panel" aria-label="Pod template">
          <div className="cl-panel-head">
            <span>Pod template</span>
            <span className="cl-dim">app: web</span>
          </div>
          <div className="cl-form">
            <div className="cl-row">
              <span className="cl-row-label">tolerations</span>
              <span className="cl-toggles">
                {NODES.map((n) => (
                  <button
                    key={n.taint.key}
                    type="button"
                    aria-pressed={tpl.tolerations.includes(n.taint.key)}
                    className={`cl-toggle${tpl.tolerations.includes(n.taint.key) ? ' is-on' : ''}`}
                    onClick={() => toggleToleration(n.taint.key)}
                  >
                    {n.taint.key}
                  </button>
                ))}
              </span>
            </div>
            <label className="cl-row">
              <span className="cl-row-label">nodeSelector</span>
              <select value={tpl.nodeSelector} onChange={(e) => update({ nodeSelector: e.target.value as Template['nodeSelector'] })}>
                <option value="">none</option>
                <option value="disktype">disktype: ssd</option>
                <option value="gpu">gpu: "true"</option>
              </select>
            </label>
            <label className="cl-row">
              <span className="cl-row-label">node affinity · required</span>
              <select value={tpl.required} onChange={(e) => update({ required: e.target.value as Template['required'] })}>
                <option value="">none</option>
                <option value="zone-a">zone In [a]</option>
                <option value="not-hdd">disktype NotIn [hdd]</option>
              </select>
            </label>
            <label className="cl-row">
              <span className="cl-row-label">node affinity · preferred</span>
              <select value={tpl.preferred} onChange={(e) => update({ preferred: e.target.value as Template['preferred'] })}>
                <option value="">none</option>
                <option value="zone-b">zone In [b], weight 80</option>
                <option value="ssd">disktype In [ssd], weight 30</option>
              </select>
            </label>
            <label className="cl-row">
              <span className="cl-row-label">pod anti-affinity</span>
              <select value={tpl.anti} onChange={(e) => update({ anti: e.target.value as Template['anti'] })}>
                <option value="">none</option>
                <option value="hostname">required: one web per node</option>
                <option value="zone">preferred: spread across zones</option>
              </select>
            </label>
          </div>
        </section>
        <YamlView title="web pod spec" source={templateYaml(tpl)} />
      </div>

      <div className="cl-stages" aria-label="Scheduling stage">
        {STAGES.map((s, i) => (
          <span key={s} className={`cl-stage${i === stageIndex ? ' is-on' : ''}${i < stageIndex ? ' is-done' : ''}`}>
            {s}
          </span>
        ))}
      </div>

      <LayoutGroup>
        <div className="cl-queue">
          <span className="cl-caption">Pending</span>
          <div className="cl-queue-pods">
            <AnimatePresence mode="popLayout">
              {queued.map((p) => (
                <motion.span
                  key={p.id}
                  layoutId={`sched-pod-${p.id}`}
                  className={`cl-pod${runningPod?.id === p.id ? ' is-active' : ''}${p.why ? ' is-stuck' : ''}`}
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.6 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                >
                  {p.name}
                </motion.span>
              ))}
            </AnimatePresence>
            {!queued.length && <span className="cl-dim">none</span>}
          </div>
        </div>

        <div className="cl-nodes cl-nodes-4">
          {NODES.map((n) => {
            const v = run?.verdicts[n.name]
            const here = pods.filter((p) => p.node === n.name)
            const state = !v ? '' : !v.ok ? ' is-out' : run.stage !== 'filter' && run.winner === n.name ? ' is-win' : ' is-fit'
            const stale = run?.stage === 'done' ? ' is-stale' : ''
            const on = taints[n.name]
            return (
              <div key={n.name} className={`cl-node${state}${stale}`}>
                <div className="cl-node-head">
                  <span>{n.name}</span>
                </div>
                <div className="cl-chips">
                  {n.labels.map(([k, val]) => (
                    <span key={k} className="cl-label">
                      {k}={val}
                    </span>
                  ))}
                </div>
                <button type="button" aria-pressed={on} className={`cl-taint is-${n.taint.effect.toLowerCase()}${on ? ' is-on' : ''}`} onClick={() => toggleTaint(n)}>
                  <span className="cl-taint-mark" aria-hidden />
                  <span className="cl-taint-text">
                    {n.taint.key}={n.taint.value}
                    <small>{n.taint.effect}</small>
                  </span>
                </button>
                <div className="cl-node-pods">
                  <AnimatePresence mode="popLayout">
                    {here.map((p) => (
                      <motion.span
                        key={p.id}
                        layoutId={`sched-pod-${p.id}`}
                        className={`cl-pod is-placed${p.evicting ? ' is-evicting' : ''}`}
                        exit={{ opacity: 0, scale: 0.5, filter: 'blur(4px)' }}
                        transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                      >
                        {p.name}
                      </motion.span>
                    ))}
                  </AnimatePresence>
                </div>
                <AnimatePresence>
                  {v && (
                    <motion.div
                      key={`${run.podId}`}
                      className="cl-verdict"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ delay: run.stage === 'filter' ? NODES.indexOf(n) * 0.18 : 0 }}
                    >
                      {!v.ok ? (
                        <span className="cl-verdict-out">✕ {v.short}</span>
                      ) : run.stage === 'filter' ? (
                        <span className="cl-verdict-ok">✓ fits</span>
                      ) : (
                        <span className="cl-score">
                          <span className="cl-score-total">{v.total}</span>
                          <span className="cl-score-parts">{v.parts.map((p) => `${p.label} ${p.value >= 0 ? '+' : ''}${p.value}`).join(' · ')}</span>
                        </span>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </LayoutGroup>

      <p className={`cl-note${note.tone ? ` is-${note.tone}` : ''}`} aria-live="polite">
        {note.text}
      </p>

      <div className="dg-actions">
        <button type="button" onClick={add} disabled={pods.length >= 12}>
          Add a pod <small>web-{nextId.current}</small>
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>
    </div>
  )
}
