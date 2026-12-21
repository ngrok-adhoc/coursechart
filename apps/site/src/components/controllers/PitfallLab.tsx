import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

interface Line {
  t: string
  text: string
  tone?: 'good' | 'warn' | 'bad'
  /** The metric after this line. */
  n?: number
}
interface Run {
  lines: Line[]
  verdict: string
}
interface Pitfall {
  id: string
  title: string
  metric: string
  bad: Run
  good: Run
  diff: { bad: string[]; good: string[] }
}

const PITFALLS: Pitfall[] = [
  {
    id: 'stale',
    title: 'Trusting the cache right after a write',
    metric: 'Deployments for shop',
    diff: {
      bad: ['GenerateName: site.Name + "-",'],
      good: ['Name: site.Name, // the same name every time'],
    },
    bad: {
      lines: [
        { t: '0ms', text: 'List Deployments owned by shop from the cache: none. Create one with generateName: shop-x7k2p.', n: 1 },
        { t: '4ms', text: 'Write status. The status change queues shop again.' },
        { t: '9ms', text: 'Second pass. The cache hasn\'t seen shop-x7k2p yet: still none. Create shop-q9m4d.', tone: 'bad', n: 2 },
        { t: '30ms', text: 'The watch delivers both creates. Two Deployments, twice the pods.', tone: 'bad', n: 2 },
      ],
      verdict: 'The cache lags behind your own writes. A random name lets the API server accept the duplicate.',
    },
    good: {
      lines: [
        { t: '0ms', text: 'Get Deployment shop from the cache: not found. Create Deployment shop.', n: 1 },
        { t: '4ms', text: 'Write status. The status change queues shop again.' },
        { t: '9ms', text: 'Second pass. The cache still says not found, so Create shop again.', tone: 'warn', n: 1 },
        { t: '10ms', text: 'The API server answers 409 AlreadyExists. Return the error and retry once the cache catches up.', tone: 'good', n: 1 },
      ],
      verdict: 'A deterministic name turns a stale read into a harmless AlreadyExists error instead of a duplicate.',
    },
  },
  {
    id: 'hotloop',
    title: 'Writing status on every pass',
    metric: 'reconciles in 1 second',
    diff: {
      bad: ['site.Status.LastChecked = metav1.Now()', 'r.Status().Update(ctx, site)'],
      good: ['if !equality.Semantic.DeepEqual(before, site.Status) {', '  r.Status().Update(ctx, site)', '}'],
    },
    bad: {
      lines: [
        { t: '0ms', text: 'Reconcile shop. Everything is in sync. Set status.lastChecked to now and write status.', n: 1 },
        { t: '3ms', text: 'The write changed shop\'s resourceVersion, so the watch sends an update. shop is queued.', tone: 'warn' },
        { t: '6ms', text: 'Reconcile again: in sync. Set lastChecked to now. Write.', tone: 'bad', n: 2 },
        { t: '12ms', text: 'Again. And again.', tone: 'bad', n: 4 },
        { t: '1s', text: 'The loop runs as fast as the API server answers, for a Website that never changed.', tone: 'bad', n: 250 },
      ],
      verdict: 'Every write is an event. A status that changes on every pass wakes the controller on every pass.',
    },
    good: {
      lines: [
        { t: '0ms', text: 'Reconcile shop. Everything is in sync. The computed status equals the stored status.', n: 1 },
        { t: '0ms', text: 'Nothing to write, so no event comes back.', tone: 'good' },
        { t: '1s', text: 'Quiet until something actually changes.', tone: 'good', n: 1 },
      ],
      verdict: 'Only write when the status differs, and keep clocks out of status. GenerationChangedPredicate on For() is a second guard.',
    },
  },
  {
    id: 'swallow',
    title: 'Swallowing errors',
    metric: 'retries',
    diff: {
      bad: ['if err != nil {', '  log.Error(err, "Failed to create DNS record")', '  return ctrl.Result{}, nil', '}'],
      good: ['if err != nil {', '  return ctrl.Result{}, err', '}'],
    },
    bad: {
      lines: [
        { t: '0s', text: 'The DNS provider times out. Log it and return nil.', tone: 'warn', n: 0 },
        { t: '0s', text: 'nil means success: the queue Forgets shop.' },
        { t: '10h', text: 'Nothing changes on shop, so nothing queues it. The record is missing until the next resync, about 10 hours later.', tone: 'bad', n: 0 },
      ],
      verdict: 'An error you don\'t return is an error nobody retries.',
    },
    good: {
      lines: [
        { t: '0s', text: 'The DNS provider times out. Return the error.', tone: 'warn', n: 0 },
        { t: '5ms', text: 'AddRateLimited: retry in 5ms.', n: 1 },
        { t: '15ms', text: 'Still down. Retry in 10ms, then 20ms, 40ms…', n: 3 },
        { t: '2s', text: 'The provider is back. The record is created and the backoff is forgotten.', tone: 'good', n: 9 },
      ],
      verdict: 'Return errors and let the queue back off. Use reconcile.TerminalError for errors that retrying can\'t fix.',
    },
  },
  {
    id: 'mutate',
    title: 'Editing objects from the cache',
    metric: 'pods that really have the label',
    diff: {
      bad: ['pod, _ := podLister.Pods(ns).Get(name)', 'pod.Labels["tier"] = "web"'],
      good: ['pod = pod.DeepCopy()', 'pod.Labels["tier"] = "web"', 'r.client.Update(ctx, pod)'],
    },
    bad: {
      lines: [
        { t: '0ms', text: 'A client-go lister returns a pointer into the shared cache. Set a label on it.', tone: 'warn', n: 0 },
        { t: '1ms', text: 'Every controller sharing that informer now sees the label, but the API server never got it.', tone: 'bad', n: 0 },
        { t: '2ms', text: 'Next pass: the cached pod has the label, so there is nothing to do. The real pod never gets it.', tone: 'bad', n: 0 },
      ],
      verdict: 'Objects from a shared informer are read-only. Changing them corrupts the cache for everyone.',
    },
    good: {
      lines: [
        { t: '0ms', text: 'DeepCopy the pod, then change the copy.', n: 0 },
        { t: '3ms', text: 'Send the copy to the API server.', n: 1 },
        { t: '9ms', text: 'The watch delivers the change and the cache updates the normal way.', tone: 'good', n: 1 },
      ],
      verdict: 'Copy before you change. controller-runtime\'s cached client hands you a deep copy by default, so what you Get is yours to edit.',
    },
  },
  {
    id: 'watch',
    title: 'Forgetting to watch what you create',
    metric: 'Deployments for shop',
    diff: {
      bad: ['ctrl.NewControllerManagedBy(mgr).', '  For(&webv1.Website{}).', '  Complete(r)'],
      good: ['ctrl.NewControllerManagedBy(mgr).', '  For(&webv1.Website{}).', '  Owns(&appsv1.Deployment{}).', '  Complete(r)'],
    },
    bad: {
      lines: [
        { t: '0s', text: 'Someone deletes Deployment shop.', tone: 'bad', n: 0 },
        { t: '0s', text: 'The controller only watches Websites. Nothing is queued.', tone: 'warn', n: 0 },
        { t: '10h', text: 'shop is down until the periodic resync queues every Website again.', tone: 'bad', n: 1 },
      ],
      verdict: 'A controller only reacts to kinds it watches. Status also goes stale: it never hears that the pods became ready.',
    },
    good: {
      lines: [
        { t: '0s', text: 'Someone deletes Deployment shop.', tone: 'bad', n: 0 },
        { t: '1ms', text: 'Owns maps the delete to its controller owner and queues web/shop.' },
        { t: '20ms', text: 'Reconcile recreates the Deployment.', tone: 'good', n: 1 },
      ],
      verdict: 'Watch every kind your reconcile reads or writes: For the parent, Owns the children, Watches with a map function for the rest.',
    },
  },
  {
    id: 'sleep',
    title: 'Waiting inside Reconcile',
    metric: 'Websites waiting for the worker',
    diff: {
      bad: ['for !certReady(site) {', '  time.Sleep(10 * time.Second)', '}'],
      good: ['if !certReady(site) {', '  return ctrl.Result{RequeueAfter: 10 * time.Second}, nil', '}'],
    },
    bad: {
      lines: [
        { t: '0s', text: 'shop waits for its certificate. Sleep in a loop.', tone: 'warn', n: 0 },
        { t: '1s', text: 'blog and docs change. They\'re queued behind shop: one worker by default.', tone: 'bad', n: 2 },
        { t: '90s', text: 'The certificate arrives. blog and docs waited 90 seconds for nothing.', tone: 'bad', n: 0 },
      ],
      verdict: 'A blocked Reconcile holds a worker. With MaxConcurrentReconciles at its default of 1, everything waits.',
    },
    good: {
      lines: [
        { t: '0s', text: 'Certificate not ready. Return RequeueAfter: 10s and free the worker.', n: 0 },
        { t: '1s', text: 'blog and docs reconcile straight away.', tone: 'good', n: 0 },
        { t: '10s', text: 'shop comes back off the queue and checks again.', tone: 'good', n: 0 },
      ],
      verdict: 'Never block. Return and ask to be called again, or better, watch the thing you are waiting for.',
    },
  },
  {
    id: 'fight',
    title: 'Fighting another controller',
    metric: 'replica changes in a minute',
    diff: {
      bad: ['deploy.Spec.Replicas = ptr.To(site.Spec.Replicas)'],
      good: ['if site.Spec.Autoscale == nil {', '  deploy.Spec.Replicas = ptr.To(site.Spec.Replicas)', '}'],
    },
    bad: {
      lines: [
        { t: '0s', text: 'A HorizontalPodAutoscaler scales Deployment shop from 2 to 6 under load.', n: 1 },
        { t: '0s', text: 'The Deployment changed, so shop is reconciled. Its spec says 2. Set replicas back to 2.', tone: 'bad', n: 2 },
        { t: '15s', text: 'The autoscaler sets 6 again. The controller sets 2 again.', tone: 'bad', n: 4 },
        { t: '60s', text: 'Pods start and stop all minute.', tone: 'bad', n: 10 },
      ],
      verdict: 'Two controllers writing one field never converge. Each one undoes the other.',
    },
    good: {
      lines: [
        { t: '0s', text: 'The autoscaler scales shop from 2 to 6.', n: 1 },
        { t: '0s', text: 'Reconcile shop. Autoscaling is on, so leave replicas alone.', tone: 'good', n: 1 },
        { t: '60s', text: 'One owner per field.', tone: 'good', n: 1 },
      ],
      verdict: 'Only set the fields you own. Server-side apply records an owner for every field and reports a conflict when two managers collide.',
    },
  },
]

const LINE_MS = 1100

/** Common controller bugs, each played next to its fix. Lessons use it as <PitfallLab />. */
export function PitfallLab() {
  const [pid, setPid] = useState(PITFALLS[0].id)
  const [fixed, setFixed] = useState(false)
  const [shown, setShown] = useState(0)
  const [run, setRun] = useState(0)
  const p = PITFALLS.find((x) => x.id === pid)!
  const r = fixed ? p.good : p.bad

  useEffect(() => {
    setShown(0)
    const timers = r.lines.map((_, n) => window.setTimeout(() => setShown(n + 1), 250 + n * LINE_MS))
    return () => timers.forEach(window.clearTimeout)
  }, [r, run])

  const metric = r.lines.slice(0, shown).reduce<number | undefined>((m, l) => l.n ?? m, undefined) ?? 0
  const finished = shown === r.lines.length

  return (
    <div className="dg ct ct-pl">
      <div className="ct-pl-picker" role="tablist" aria-label="Pitfall">
        {PITFALLS.map((x, n) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            aria-selected={x.id === pid}
            className={x.id === pid ? 'is-on' : undefined}
            onClick={() => {
              setPid(x.id)
              setFixed(false)
            }}
          >
            <span>{n + 1}</span>
            {x.title}
          </button>
        ))}
      </div>

      <div className="ct-pl-main">
        <div className="ct-pl-bar">
          <div className="dg-segment" role="radiogroup" aria-label="Version">
            <button type="button" role="radio" aria-checked={!fixed} className={!fixed ? 'is-on' : undefined} onClick={() => setFixed(false)}>
              buggy
            </button>
            <button type="button" role="radio" aria-checked={fixed} className={fixed ? 'is-on' : undefined} onClick={() => setFixed(true)}>
              fixed
            </button>
          </div>
          <div className={`ct-pl-metric${fixed ? ' is-good' : ' is-bad'}`}>
            <motion.b key={`${pid}-${fixed}-${metric}`} initial={{ scale: 1.35, opacity: 0.5 }} animate={{ scale: 1, opacity: 1 }}>
              {metric}
            </motion.b>
            <span>{p.metric}</span>
          </div>
        </div>

        <pre className={`ct-code ct-pl-diff${fixed ? ' is-good' : ' is-bad'}`} aria-label={fixed ? 'Fixed code' : 'Buggy code'}>
          {(fixed ? p.diff.good : p.diff.bad).map((l, n) => (
            <div key={`${pid}-${fixed}-${n}`} className="ct-code-line">
              <i aria-hidden="true">{fixed ? '+' : '−'}</i>
              {l}
            </div>
          ))}
        </pre>

        <ol className="ct-pl-trace" aria-live="polite">
          <AnimatePresence mode="popLayout">
            {r.lines.slice(0, shown).map((l, n) => (
              <motion.li key={`${pid}-${fixed}-${run}-${n}`} className={l.tone ? `is-${l.tone}` : undefined} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}>
                <time>{l.t}</time>
                <span>{l.text}</span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
        <motion.p className={`ct-pl-verdict${fixed ? ' is-good' : ' is-bad'}`} animate={{ opacity: finished ? 1 : 0 }} transition={{ duration: 0.4 }}>
          {r.verdict}
        </motion.p>
        <div className="dg-actions">
          <button type="button" onClick={() => setRun((n) => n + 1)}>
            Replay
          </button>
          <button type="button" onClick={() => setFixed((f) => !f)}>
            {fixed ? 'Show the bug' : 'Show the fix'}
          </button>
        </div>
      </div>
    </div>
  )
}
