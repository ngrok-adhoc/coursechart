import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

/** The reconcile function, one entry per line. Keys name the lines that steps point at. */
const CODE: { key?: string; text: string; indent: number }[] = [
  { text: 'func (r *WebsiteReconciler) Reconcile(', indent: 0 },
  { text: 'ctx context.Context, req ctrl.Request,', indent: 1 },
  { text: ') (ctrl.Result, error) {', indent: 0 },
  { key: 'get', text: 'site := &webv1.Website{}', indent: 1 },
  { key: 'get', text: 'err := r.Get(ctx, req.NamespacedName, site)', indent: 1 },
  { key: 'notfound', text: 'if err != nil {', indent: 1 },
  { key: 'notfound', text: 'return ctrl.Result{}, client.IgnoreNotFound(err)', indent: 2 },
  { key: 'notfound', text: '}', indent: 1 },
  { text: '', indent: 0 },
  { key: 'deleting', text: 'if !site.DeletionTimestamp.IsZero() {', indent: 1 },
  { key: 'deleting', text: 'return r.cleanUp(ctx, site)', indent: 2 },
  { key: 'deleting', text: '}', indent: 1 },
  { key: 'finalizer', text: 'if controllerutil.AddFinalizer(site, dnsFinalizer) {', indent: 1 },
  { key: 'finalizer', text: 'return ctrl.Result{}, r.Update(ctx, site)', indent: 2 },
  { key: 'finalizer', text: '}', indent: 1 },
  { text: '', indent: 0 },
  { key: 'deploy', text: 'deploy, err := r.ensureDeployment(ctx, site)', indent: 1 },
  { key: 'deploy', text: 'if err != nil {', indent: 1 },
  { key: 'deploy', text: 'return ctrl.Result{}, err', indent: 2 },
  { key: 'deploy', text: '}', indent: 1 },
  { key: 'dns', text: 'err = r.dns.Ensure(ctx, site.Spec.Host)', indent: 1 },
  { key: 'dns', text: 'if err != nil {', indent: 1 },
  { key: 'dns', text: 'return ctrl.Result{}, err', indent: 2 },
  { key: 'dns', text: '}', indent: 1 },
  { text: '', indent: 0 },
  { key: 'status', text: 'setReady(site, deploy)', indent: 1 },
  { key: 'status', text: 'site.Status.ObservedGeneration = site.Generation', indent: 1 },
  { key: 'write', text: 'return ctrl.Result{}, r.Status().Update(ctx, site)', indent: 1 },
  { text: '}', indent: 0 },
]

interface World {
  exists: boolean
  generation: number
  finalizer: boolean
  deleting: boolean
  observed: number
  ready: 'True' | 'False' | 'none'
  reason: string
  deploy: 'none' | 'starting' | 'ready'
  dns: boolean
}
interface Step {
  line: string
  note: string
  set?: Partial<World>
  /** What this pass returned, shown once it returns. */
  ret?: string
  tone?: 'good' | 'warn' | 'bad'
  /** An event that starts the next pass. */
  trigger?: string
}

const START: World = { exists: true, generation: 1, finalizer: false, deleting: false, observed: 0, ready: 'none', reason: '', deploy: 'none', dns: false }
const STEADY: World = { exists: true, generation: 2, finalizer: true, deleting: false, observed: 2, ready: 'True', reason: 'Available', deploy: 'ready', dns: true }

const SCENARIOS: { id: string; label: string; start: World; first: string; steps: Step[] }[] = [
  {
    id: 'create',
    label: 'New Website',
    start: START,
    first: 'You applied Website shop. The watch on Websites queues web/shop.',
    steps: [
      { line: 'get', note: 'Read shop from the informer cache. It has no finalizer and no status yet.' },
      { line: 'deleting', note: 'Not being deleted. Carry on.' },
      { line: 'finalizer', note: 'AddFinalizer added dnsFinalizer, so save it before creating anything outside the cluster.', set: { finalizer: true }, ret: 'ctrl.Result{}, nil', trigger: 'That Update changed shop, so the watch queues web/shop again.' },
      { line: 'get', note: 'Second pass. The cached copy now carries the finalizer.' },
      { line: 'finalizer', note: 'The finalizer is already there, so AddFinalizer returns false.' },
      { line: 'deploy', note: 'No Deployment named shop exists. Create one, with a controller ownerReference back to shop.', set: { deploy: 'starting' } },
      { line: 'dns', note: 'Create the DNS record for shop.example.com at the DNS provider.', set: { dns: true } },
      { line: 'status', note: '0 of 2 replicas ready, so set Ready to False and observedGeneration to 1 on the in-memory copy.' },
      { line: 'write', note: 'Write status through the /status subresource. generation stays 1.', set: { ready: 'False', reason: 'Progressing', observed: 1 }, ret: 'ctrl.Result{}, nil', tone: 'good', trigger: 'The pods come up and the Deployment\'s status changes. Owns(&Deployment{}) maps that to its owner: web/shop.' },
      { line: 'get', note: 'Third pass, started by the Deployment, not by shop.', set: { deploy: 'ready' } },
      { line: 'deploy', note: 'The Deployment exists and matches. Nothing to change.' },
      { line: 'dns', note: 'The record exists. Ensure is a no-op.' },
      { line: 'status', note: '2 of 2 ready, so Ready becomes True.' },
      { line: 'write', note: 'Status written. Nothing else is waiting, so the key leaves the queue until something changes.', set: { ready: 'True', reason: 'Available' }, ret: 'ctrl.Result{}, nil', tone: 'good' },
    ],
  },
  {
    id: 'drift',
    label: 'Deployment deleted',
    start: STEADY,
    first: 'Someone ran kubectl delete deployment shop. Owns(&Deployment{}) maps the delete event to web/shop.',
    steps: [
      { line: 'get', note: 'Read shop. Its spec has not changed: generation 2, observedGeneration 2.', set: { deploy: 'none' } },
      { line: 'deleting', note: 'Not being deleted.' },
      { line: 'finalizer', note: 'Finalizer present.' },
      { line: 'deploy', note: 'No Deployment found, so create it again. The request never said "deleted": the function just compares what should exist with what does.', set: { deploy: 'starting' } },
      { line: 'dns', note: 'DNS record still there.' },
      { line: 'status', note: 'Ready is False while the new pods start.' },
      { line: 'write', note: 'Status written.', set: { ready: 'False', reason: 'Progressing' }, ret: 'ctrl.Result{}, nil', trigger: 'The new pods become ready. The Deployment changes, so web/shop is queued again.' },
      { line: 'get', note: 'Read shop again.', set: { deploy: 'ready' } },
      { line: 'status', note: 'Everything exists and the Deployment is ready. Ready is True.' },
      { line: 'write', note: 'Back in sync.', set: { ready: 'True', reason: 'Available' }, ret: 'ctrl.Result{}, nil', tone: 'good' },
    ],
  },
  {
    id: 'conflict',
    label: 'Write conflict',
    start: { ...STEADY, generation: 3 },
    first: 'You edited shop\'s spec (generation 3) while another client also updated shop.',
    steps: [
      { line: 'get', note: 'The cache still holds the copy from before the other client\'s write: resourceVersion 5120.' },
      { line: 'deploy', note: 'Roll the Deployment to the new spec.', set: { deploy: 'starting' } },
      { line: 'dns', note: 'DNS unchanged.' },
      { line: 'status', note: 'Ready is False while the rollout runs, and observedGeneration is 3.' },
      {
        line: 'write',
        note: 'The update carries resourceVersion 5120, but shop is now at 5127. The API server rejects it: 409 Conflict. Nothing was written.',
        ret: 'ctrl.Result{}, err (409 Conflict)',
        tone: 'bad',
        trigger: 'An error requeues web/shop with backoff. By then the cache has caught up.',
      },
      { line: 'get', note: 'Read the fresh copy at resourceVersion 5127.' },
      { line: 'deploy', note: 'The Deployment already has the new template from the last pass.' },
      { line: 'status', note: 'Recompute status from what exists now, not from the failed attempt.' },
      { line: 'write', note: 'This time the resourceVersion matches, so the write succeeds.', set: { ready: 'False', reason: 'Progressing', observed: 3 }, ret: 'ctrl.Result{}, nil', tone: 'good' },
    ],
  },
  {
    id: 'delete',
    label: 'Website deleted',
    start: STEADY,
    first: 'You ran kubectl delete website shop. Its finalizer holds it: the API server only sets deletionTimestamp.',
    steps: [
      { line: 'get', note: 'shop is still readable, now with a deletionTimestamp.', set: { deleting: true } },
      { line: 'deleting', note: 'Being deleted. cleanUp removes the DNS record outside the cluster, then removes the finalizer.', set: { dns: false } },
      {
        line: 'deleting',
        note: 'With no finalizers left, the API server deletes shop. The garbage collector deletes the Deployment it owned.',
        set: { finalizer: false, exists: false, deploy: 'none' },
        ret: 'ctrl.Result{}, nil',
        trigger: 'The delete events for shop and its Deployment both queue web/shop.',
      },
      { line: 'get', note: 'Get returns NotFound: shop is gone.' },
      { line: 'notfound', note: 'IgnoreNotFound turns that into nil. Nothing left to do, and no error to retry.', ret: 'ctrl.Result{}, nil', tone: 'good' },
    ],
  },
]

function worldAt(scenario: (typeof SCENARIOS)[number], index: number): World {
  let w = scenario.start
  for (let i = 0; i <= index && i < scenario.steps.length; i++) w = { ...w, ...scenario.steps[i].set }
  return w
}

/** Which pass (1, 2, 3…) a step belongs to: a new pass starts after every step that returned. */
function passOf(steps: Step[], index: number) {
  let pass = 1
  for (let i = 0; i < index; i++) if (steps[i].ret) pass++
  return pass
}

const PLAY_MS = 2400

/**
 * Step through a controller-runtime Reconcile for a Website: the code on one side, what it changes on the other.
 * Lessons use it as <ReconcileStepper />.
 */
export function ReconcileStepper() {
  const [sid, setSid] = useState(SCENARIOS[0].id)
  const [i, setI] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const scenario = SCENARIOS.find((x) => x.id === sid)!
  const steps = scenario.steps
  const step = i >= 0 ? steps[i] : undefined
  const w = i >= 0 ? worldAt(scenario, i) : scenario.start
  const done = i === steps.length - 1

  useEffect(() => {
    if (!playing) return
    if (done) {
      setPlaying(false)
      return
    }
    const t = window.setTimeout(() => setI((n) => n + 1), i < 0 ? 600 : PLAY_MS)
    return () => window.clearTimeout(t)
  }, [playing, i, done])

  // On phones the code pane scrolls inside a fixed height, so keep the active line in view next to the cluster state.
  const code = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const pane = code.current
    const line = pane?.querySelector<HTMLElement>('.ct-code-line.is-on')
    if (!pane || pane.scrollHeight <= pane.clientHeight) return
    pane.scrollTo({ top: line ? line.offsetTop - pane.clientHeight / 2 : 0, behavior: 'smooth' })
  }, [sid, i])

  const pick = (id: string) => {
    setSid(id)
    setI(-1)
    setPlaying(false)
  }

  return (
    <div className="dg ct ct-rs">
      <div className="dg-tabs" role="tablist" aria-label="Scenario">
        {SCENARIOS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={x.id === sid} className={x.id === sid ? 'is-on' : undefined} onClick={() => pick(x.id)}>
            {x.label}
          </button>
        ))}
      </div>

      <div className="ct-rs-grid">
        <pre ref={code} className="ct-code" aria-label="Reconcile function">
          {CODE.map((l, n) => {
            const on = step && l.key === step.line
            return (
              <div key={n} className={`ct-code-line${on ? ' is-on' : ''}${l.text ? '' : ' is-blank'}`} style={{ paddingLeft: `calc(${l.indent * 2}ch + 14px)` }}>
                {on && <motion.span layoutId="ct-rs-cursor" className="ct-code-cursor" transition={{ type: 'spring', stiffness: 380, damping: 34 }} />}
                {l.text || ' '}
              </div>
            )
          })}
        </pre>

        <div className="ct-rs-side">
          <div className={`ct-rs-note${step?.tone ? ` is-${step.tone}` : ''}`} aria-live="polite">
            <div className="ct-head">
              <span>{i < 0 ? 'Event' : `Pass ${passOf(steps, i)} · step ${i + 1} of ${steps.length}`}</span>
            </div>
            <AnimatePresence mode="wait">
              <motion.p key={`${sid}-${i}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
                {i < 0 ? scenario.first : step!.note}
              </motion.p>
            </AnimatePresence>
            {step?.ret && (
              <div className={`ct-rs-ret${step.tone === 'bad' ? ' is-bad' : ''}`}>
                <span>returns</span> <code>{step.ret}</code>
              </div>
            )}
            {step?.trigger && <p className="ct-rs-trigger">{step.trigger}</p>}
          </div>

          <div className="ct-rs-world">
            <section className={`ct-obj is-controller${w.exists ? '' : ' is-gone'}${w.deleting && w.exists ? ' is-deleting' : ''}`}>
              <header>
                <b>Website shop</b>
                {!w.exists ? <span className="ct-tag is-bad">deleted</span> : w.deleting ? <span className="ct-tag is-warn">Terminating</span> : null}
              </header>
              <dl>
                <dt>generation</dt>
                <dd>{w.generation}</dd>
                <dt>finalizers</dt>
                <dd>{w.finalizer ? 'web.example.com/dns' : '[]'}</dd>
                <dt>observedGeneration</dt>
                <dd className={w.observed !== w.generation ? 'is-warn' : undefined}>{w.observed || '–'}</dd>
                <dt>Ready</dt>
                <dd className={w.ready === 'True' ? 'is-good' : w.ready === 'False' ? 'is-warn' : undefined}>{w.ready === 'none' ? '–' : `${w.ready} · ${w.reason}`}</dd>
              </dl>
            </section>
            <section className={`ct-obj${w.deploy === 'none' ? ' is-gone' : ''}`}>
              <header>
                <b>Deployment shop</b>
                {w.deploy === 'none' ? <span className="ct-tag is-bad">missing</span> : <span className={`ct-tag ${w.deploy === 'ready' ? 'is-good' : 'is-warn'}`}>{w.deploy === 'ready' ? '2/2 ready' : '0/2 ready'}</span>}
              </header>
              <dl>
                <dt>ownerReferences</dt>
                <dd>{w.deploy === 'none' ? '–' : 'Website shop · controller'}</dd>
              </dl>
            </section>
            <section className={`ct-obj is-external${w.dns ? '' : ' is-gone'}`}>
              <header>
                <b>DNS record</b>
                <span className={`ct-tag ${w.dns ? 'is-good' : 'is-bad'}`}>{w.dns ? 'exists' : 'none'}</span>
              </header>
              <dl>
                <dt>outside the cluster</dt>
                <dd>shop.example.com</dd>
              </dl>
            </section>
          </div>
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => setI((n) => Math.max(-1, n - 1))} disabled={i < 0}>
          Back
        </button>
        <button type="button" onClick={() => setI((n) => n + 1)} disabled={done}>
          Step
        </button>
        <button
          type="button"
          onClick={() => {
            if (done) setI(-1)
            setPlaying((p) => !p)
          }}
        >
          {playing ? 'Pause' : done ? 'Replay' : 'Play'}
        </button>
      </div>
    </div>
  )
}
