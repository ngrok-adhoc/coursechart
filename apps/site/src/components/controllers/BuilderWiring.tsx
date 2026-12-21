import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Line = 'for' | 'pred' | 'owns' | 'watches' | 'map' | null

const CODE: { line: Line; text: string; indent: number }[] = [
  { line: null, text: 'ctrl.NewControllerManagedBy(mgr).', indent: 0 },
  { line: 'for', text: 'For(&webv1.Website{},', indent: 1 },
  { line: 'pred', text: 'builder.WithPredicates(predicate.GenerationChangedPredicate{})).', indent: 2 },
  { line: 'owns', text: 'Owns(&appsv1.Deployment{}).', indent: 1 },
  { line: 'watches', text: 'Watches(&corev1.ConfigMap{},', indent: 1 },
  { line: 'map', text: 'handler.EnqueueRequestsFromMapFunc(r.sitesUsingTheme)).', indent: 2 },
  { line: null, text: 'Complete(r)', indent: 1 },
]

interface Trace {
  id: string
  label: string
  kind: 'Website' | 'Deployment' | 'ConfigMap' | 'Pod'
  event: string
  /** Which builder line picks the event up; null when nothing watches this kind. */
  source: Line
  handler: string
  predicate?: { pass: boolean; why: string }
  keys: string[]
  why: string
}

const TRACES: Trace[] = [
  {
    id: 'spec',
    label: 'Edit shop’s spec',
    kind: 'Website',
    event: 'Update · Website shop · generation 4 → 5',
    source: 'for',
    handler: 'EnqueueRequestForObject → web/shop',
    predicate: { pass: true, why: 'generation changed' },
    keys: ['shop'],
    why: 'A spec change bumps generation, so the predicate lets it through.',
  },
  {
    id: 'status',
    label: 'Controller writes shop’s status',
    kind: 'Website',
    event: 'Update · Website shop · status only, generation 5',
    source: 'for',
    handler: 'EnqueueRequestForObject → web/shop',
    predicate: { pass: false, why: 'generation unchanged' },
    keys: [],
    why: 'Status writes go through /status and leave generation alone, so the controller doesn’t wake itself up.',
  },
  {
    id: 'label',
    label: 'Label shop',
    kind: 'Website',
    event: 'Update · Website shop · labels changed',
    source: 'for',
    handler: 'EnqueueRequestForObject → web/shop',
    predicate: { pass: false, why: 'generation unchanged' },
    keys: [],
    why: 'Metadata changes don’t bump generation either. If your controller reads labels, add LabelChangedPredicate with predicate.Or.',
  },
  {
    id: 'delsite',
    label: 'Delete Website docs',
    kind: 'Website',
    event: 'Delete · Website docs',
    source: 'for',
    handler: 'EnqueueRequestForObject → web/docs',
    predicate: { pass: true, why: 'it only filters updates' },
    keys: ['docs'],
    why: 'GenerationChangedPredicate only judges update events. Creates and deletes always pass.',
  },
  {
    id: 'ready',
    label: 'blog’s pods become ready',
    kind: 'Deployment',
    event: 'Update · Deployment blog · readyReplicas 1 → 2',
    source: 'owns',
    handler: 'EnqueueRequestForOwner → controller owner: Website blog',
    keys: ['blog'],
    why: 'Owns maps a child’s event to the owner in its controller ownerReference. That’s how blog’s status learns the pods are up.',
  },
  {
    id: 'deldep',
    label: 'Delete Deployment shop',
    kind: 'Deployment',
    event: 'Delete · Deployment shop',
    source: 'owns',
    handler: 'EnqueueRequestForOwner → controller owner: Website shop',
    keys: ['shop'],
    why: 'The owner is reconciled and recreates its Deployment within moments.',
  },
  {
    id: 'legacy',
    label: 'Scale Deployment legacy',
    kind: 'Deployment',
    event: 'Update · Deployment legacy · replicas 1 → 3',
    source: 'owns',
    handler: 'EnqueueRequestForOwner → no Website owner',
    keys: [],
    why: 'legacy has no controller ownerReference pointing at a Website, so there is nobody to enqueue.',
  },
  {
    id: 'theme',
    label: 'Edit ConfigMap dark',
    kind: 'ConfigMap',
    event: 'Update · ConfigMap dark',
    source: 'watches',
    handler: 'sitesUsingTheme(dark) → shop, blog',
    keys: ['shop', 'blog'],
    why: 'ConfigMaps don’t point at Websites, so a map function looks up which Websites use this one. One event, two requests.',
  },
  {
    id: 'other',
    label: 'Edit ConfigMap settings',
    kind: 'ConfigMap',
    event: 'Update · ConfigMap settings',
    source: 'watches',
    handler: 'sitesUsingTheme(settings) → none',
    keys: [],
    why: 'No Website uses it, so the map function returns an empty list.',
  },
  {
    id: 'pod',
    label: 'A pod restarts',
    kind: 'Pod',
    event: 'Update · Pod shop-7f9c-x2k4q',
    source: null,
    handler: '',
    keys: [],
    why: 'This controller has no watch on Pods, so the event never reaches it. The Deployment it owns notices instead.',
  },
]

const STAGE_MS = 420

/**
 * Click an event and follow it through a controller-runtime builder: which watch sees it, what the handler maps
 * it to, whether a predicate drops it, and which requests reach the queue. Lessons use it as <BuilderWiring />.
 */
export function BuilderWiring() {
  const [tid, setTid] = useState<string | null>(null)
  const [run, setRun] = useState(0)
  const [stage, setStage] = useState(0)
  const [queue, setQueue] = useState<string[]>([])
  const t = TRACES.find((x) => x.id === tid)

  // Reveal the trace one stage at a time, then add its keys to the queue.
  useEffect(() => {
    if (!t) return
    setStage(0)
    const timers = [1, 2, 3, 4].map((n) => window.setTimeout(() => setStage(n), n * STAGE_MS))
    timers.push(window.setTimeout(() => setQueue((q) => [...q, ...t.keys.filter((k) => !q.includes(k))]), 4 * STAGE_MS))
    return () => timers.forEach(window.clearTimeout)
  }, [t, run])

  const lit = (line: Line) => {
    if (!t || !line) return false
    if (line === t.source && stage >= 1) return true
    if (line === 'pred' && t.predicate && stage >= 3) return true
    if (line === 'map' && t.source === 'watches' && stage >= 2) return true
    return false
  }
  const dropped = t && (t.source === null || (t.predicate && !t.predicate.pass) || t.keys.length === 0)

  const stages = t
    ? [
        { label: 'Event', value: t.event, state: 'ok' },
        { label: 'Watch', value: t.source ? `${t.kind} informer` : `no watch on ${t.kind}s`, state: t.source ? 'ok' : 'stop' },
        { label: 'Handler', value: t.source ? t.handler : '–', state: !t.source ? 'skip' : t.keys.length || t.predicate ? 'ok' : 'stop' },
        { label: 'Predicate', value: t.predicate ? `${t.predicate.pass ? 'pass' : 'drop'}: ${t.predicate.why}` : 'none on this watch', state: t.predicate ? (t.predicate.pass ? 'ok' : 'stop') : !t.source ? 'skip' : 'ok' },
        { label: 'Requests', value: t.keys.length ? t.keys.map((k) => `web/${k}`).join(', ') : 'none', state: t.keys.length ? 'ok' : 'stop' },
      ]
    : []

  return (
    <div className="dg ct ct-bw">
      <pre className="ct-code ct-bw-code" aria-label="Controller setup">
        {CODE.map((l, n) => (
          <div key={n} className={`ct-code-line${lit(l.line) ? ' is-on' : ''}`} style={{ paddingLeft: `calc(${l.indent * 2}ch + 14px)` }}>
            {lit(l.line) && <motion.span layoutId={`ct-bw-hl-${l.line}`} className={`ct-code-cursor${t?.predicate && !t.predicate.pass && l.line === 'pred' ? ' is-bad' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} />}
            {l.text}
          </div>
        ))}
      </pre>

      <div className="ct-bw-events" role="group" aria-label="Events">
        {(['Website', 'Deployment', 'ConfigMap', 'Pod'] as const).map((kind) => (
          <div key={kind} className="ct-bw-kind">
            <span className="ct-bw-kind-name">{kind}</span>
            {TRACES.filter((x) => x.kind === kind).map((x) => (
              <button
                key={x.id}
                type="button"
                className={`ct-mini${x.id === tid ? ' is-picked' : ''}`}
                aria-pressed={x.id === tid}
                onClick={() => {
                  setTid(x.id)
                  setRun((r) => r + 1)
                }}
              >
                {x.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      <ol className="ct-bw-trace" aria-live="polite">
        {t ? (
          stages.map((st, n) => (
            <motion.li
              key={`${t.id}-${run}-${n}`}
              className={`ct-bw-stage is-${st.state}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: stage >= n ? 1 : 0, y: stage >= n ? 0 : 6 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            >
              <span className="ct-bw-stage-label">{st.label}</span>
              <span className="ct-bw-stage-value">{st.value.replace(/\(/g, '\u200b(')}</span>
            </motion.li>
          ))
        ) : (
          <li className="ct-empty">Pick an event above.</li>
        )}
      </ol>
      {t && stage >= 4 && (
        <motion.p className={`ct-bw-why${dropped ? ' is-drop' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {t.why}
        </motion.p>
      )}

      <div className="ct-panel ct-bw-queue">
        <header className="ct-head">
          <span>Work queue</span>
          <button type="button" className="ct-mini" onClick={() => setQueue([])} disabled={!queue.length}>
            clear
          </button>
        </header>
        <ol className="ct-chips">
          <AnimatePresence>
            {queue.map((k) => (
              <motion.li key={k} className="ct-chip is-key" initial={{ opacity: 0, scale: 0.5, y: -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ type: 'spring', stiffness: 300, damping: 24 }}>
                web/{k}
              </motion.li>
            ))}
          </AnimatePresence>
          {!queue.length && <li className="ct-empty">empty</li>}
        </ol>
      </div>
    </div>
  )
}
