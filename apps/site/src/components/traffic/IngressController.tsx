import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'

type Controller = 'none' | 'running'
type ClassName = 'edge' | 'internal' | 'omitted'

interface Step {
  from: string
  to: string
  text: string
  tone?: 'good' | 'bad' | 'warn'
}

const ADDRESS = '203.0.113.10'
const START_PODS = { storefront: ['10.244.1.7', '10.244.2.4'], api: ['10.244.1.9', '10.244.2.8'] }

function plan(controller: Controller, cls: ClassName, isDefault: boolean): Step[] {
  const resolved = cls === 'omitted' && isDefault ? 'edge' : cls
  const steps: Step[] = [
    {
      from: 'you',
      to: 'api',
      text:
        cls === 'omitted' && isDefault
          ? 'The API server stores Ingress shop. It has no class, so admission fills in the default: ingressClassName: edge.'
          : 'The API server validates Ingress shop and stores it. Nothing else happens on its own.',
    },
  ]
  if (controller === 'none') {
    steps.push({ from: 'api', to: 'ctrl', text: 'No ingress controller runs in this cluster, so nobody acts on the Ingress. It stays stored and unused, with no address.', tone: 'bad' })
    return steps
  }
  if (resolved === 'internal') {
    steps.push({ from: 'api', to: 'ctrl', text: 'edge-controller sees the Ingress, but it asks for class internal, which belongs to another controller. edge-controller leaves it alone.', tone: 'bad' })
    return steps
  }
  if (resolved === 'omitted') {
    steps.push({ from: 'api', to: 'ctrl', text: 'The Ingress has no class and the cluster has no default class. This controller skips it; some others would claim it, so check yours.', tone: 'warn' })
    return steps
  }
  steps.push(
    { from: 'api', to: 'ctrl', text: 'edge-controller watches Ingresses of class edge and picks this one up.' },
    { from: 'eps', to: 'ctrl', text: 'It reads Services storefront and api and their EndpointSlices to learn the ready pod IPs.' },
    { from: 'ctrl', to: 'proxy', text: 'It turns the rules into proxy configuration and loads it into its proxy pods.' },
    { from: 'ctrl', to: 'api', text: `It writes the proxy's address, ${ADDRESS}, into the Ingress status.`, tone: 'good' },
  )
  return steps
}

const CLASSES: { id: ClassName; label: string }[] = [
  { id: 'edge', label: 'edge' },
  { id: 'internal', label: 'internal' },
  { id: 'omitted', label: 'left out' },
]

/**
 * What happens after `kubectl apply` of an Ingress: the API server stores it, and only a controller whose class
 * matches turns it into proxy configuration and an address. Lessons use it as <IngressController />.
 */
export function IngressController() {
  const [controller, setController] = useState<Controller>('running')
  const [cls, setCls] = useState<ClassName>('edge')
  const [isDefault, setIsDefault] = useState(false)
  const [run, setRun] = useState<{ id: number; steps: Step[]; at: number } | null>(null)
  const [pods, setPods] = useState(START_PODS)
  const [fresh, setFresh] = useState<string | null>(null)
  const runId = useRef(0)
  const timer = useRef(0)
  const { stage, anchor, anchors } = useAnchors(controller)

  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!run || run.at >= run.steps.length - 1) return
    timer.current = window.setTimeout(() => setRun((r) => r && { ...r, at: r.at + 1 }), 1300)
    return () => clearTimeout(timer.current)
  }, [run])

  const reset = () => {
    clearTimeout(timer.current)
    setRun(null)
    setPods(START_PODS)
    setFresh(null)
  }
  const apply = () => {
    reset()
    setRun({ id: ++runId.current, steps: plan(controller, cls, isDefault), at: 0 })
  }

  const done = !!run && run.at === run.steps.length - 1
  const programmed = done && run.steps[run.steps.length - 1].tone === 'good'
  const step = run?.steps[run.at]
  const trail = run ? run.steps.slice(0, run.at + 1) : []
  const lit = new Set(trail.flatMap((s) => [s.from, s.to]))
  const shownClass = cls === 'omitted' ? (isDefault && run ? 'edge' : '<none>') : cls

  const scale = () => {
    const ip = `10.244.${pods.api.length % 2 ? 2 : 1}.${20 + pods.api.length * 3}`
    setPods((p) => ({ ...p, api: [...p.api, ip] }))
    setFresh(ip)
    setRun((r) => r && { ...r, steps: [...r.steps, { from: 'eps', to: 'ctrl', text: `A new api pod, ${ip}, becomes ready. The controller sees the EndpointSlice change and adds it to the proxy, with no change to the Ingress.`, tone: 'good' }], at: r.at + 1 })
  }

  const wire = (a: string, b: string) => {
    const on = trail.some((s) => (s.from === a && s.to === b) || (s.from === b && s.to === a))
    const bad = on && step && (step.from === a || step.to === a) && (step.from === b || step.to === b) && step.tone === 'bad'
    return <path key={`${a}-${b}`} d={edgePath(anchors[a], anchors[b])} className={`tr-wire${bad ? ' is-bad' : on ? '' : ' is-off'}`} />
  }

  return (
    <div className="dg tr ic">
      <div className="ic-controls">
        <div className="dg-field">
          <span>controller</span>
          <span className="dg-segment" role="radiogroup" aria-label="Ingress controller">
            {(['none', 'running'] as const).map((c) => (
              <button key={c} type="button" role="radio" aria-checked={controller === c} className={controller === c ? 'is-on' : undefined} onClick={() => (setController(c), reset())}>
                {c === 'none' ? 'none installed' : 'edge-controller'}
              </button>
            ))}
          </span>
        </div>
        <div className="dg-field">
          <span>ingressClassName</span>
          <span className="dg-segment" role="radiogroup" aria-label="ingressClassName">
            {CLASSES.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={cls === c.id} className={cls === c.id ? 'is-on' : undefined} onClick={() => (setCls(c.id), reset())}>
                {c.label}
              </button>
            ))}
          </span>
        </div>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={isDefault} onChange={(e) => (setIsDefault(e.target.checked), reset())} />
          edge is the default IngressClass
        </label>
      </div>

      <div className="ic-stage" ref={stage}>
        <svg className="tr-wires" aria-hidden>
          {wire('you', 'api')}
          {wire('api', 'ctrl')}
          {wire('eps', 'ctrl')}
          {wire('ctrl', 'proxy')}
        </svg>
        <div className={`ic-box ic-you${lit.has('you') ? ' is-lit' : ''}`} ref={anchor('you')}>
          <span className="tr-kicker">you</span>
          <code>kubectl apply</code>
        </div>
        <div className={`ic-box ic-api${lit.has('api') ? ' is-lit' : ''}`} ref={anchor('api')}>
          <span className="tr-kicker">API server</span>
          <code>Ingress shop</code>
          <small>class: {shownClass}</small>
        </div>
        <div className={`ic-box ic-eps${lit.has('eps') ? ' is-lit' : ''}`} ref={anchor('eps')}>
          <span className="tr-kicker">EndpointSlices</span>
          <code>storefront · {pods.storefront.length} ready</code>
          <code>api · {pods.api.length} ready</code>
        </div>
        <div className={`ic-box ic-ctrl${controller === 'none' ? ' is-missing' : ''}${lit.has('ctrl') ? ' is-lit' : ''}`} ref={anchor('ctrl')}>
          <span className="tr-kicker">ingress controller</span>
          <code>{controller === 'none' ? 'not installed' : 'edge-controller'}</code>
          {controller === 'running' && <small>watches class edge</small>}
        </div>
        <div className={`ic-box ic-proxy${controller === 'none' ? ' is-missing' : ''}${lit.has('proxy') ? ' is-lit' : ''}`} ref={anchor('proxy')}>
          <span className="tr-kicker">proxy pods</span>
          <code>{controller === 'none' ? '—' : programmed ? `serving ${ADDRESS}` : 'no routes yet'}</code>
        </div>

        {run && step && anchors[step.from] && anchors[step.to] && (
          <motion.span
            key={`${run.id}-${run.at}`}
            className={`tr-dot${step.tone === 'bad' ? ' is-bad' : step.tone === 'good' ? ' is-good' : step.tone === 'warn' ? ' is-alt' : ''}`}
            initial={{ x: anchors[step.from].x, y: anchors[step.from].y, opacity: 0 }}
            animate={{ x: anchors[step.to].x, y: anchors[step.to].y, opacity: [0, 1, 1, step.tone === 'bad' || step.tone === 'warn' ? 0.2 : 0] }}
            transition={{ duration: 0.9, ease: [0.45, 0, 0.2, 1] }}
          />
        )}
      </div>

      <div className="dg-actions">
        <button type="button" onClick={apply}>
          Apply the Ingress
        </button>
        {programmed && (
          <button type="button" onClick={scale} disabled={pods.api.length >= 5}>
            Add an api pod
          </button>
        )}
      </div>

      <ol className="ic-log" aria-live="polite">
        {trail.map((s, i) => (
          <motion.li key={`${run!.id}-${i}`} className={s.tone ? `is-${s.tone}` : undefined} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            <span>{i + 1}</span>
            {s.text}
          </motion.li>
        ))}
        {!run && <li className="tr-muted">Pick a setup, then apply the Ingress.</li>}
      </ol>

      <div className="ic-out">
        <div className="tr-panel">
          <div className="tr-kicker">proxy config the controller renders</div>
          <AnimatePresence mode="wait" initial={false}>
            {programmed ? (
              <motion.pre key="cfg" className="ic-config" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <span className="c"># generated from Ingress shop, do not edit</span>
                {'\n'}host <span className="s">shop.example.com</span>
                {'\n'}  path <span className="n">/</span>    → <span className="k">storefront</span>
                {pods.storefront.map((ip) => (
                  <span key={ip}>{`\n      ${ip}:8080`}</span>
                ))}
                {'\n'}  path <span className="n">/api</span> → <span className="k">api</span>
                {pods.api.map((ip) => (
                  <motion.span key={ip} className={ip === fresh ? 'hl' : undefined} initial={ip === fresh ? { opacity: 0 } : false} animate={{ opacity: 1 }}>{`\n      ${ip}:8080`}</motion.span>
                ))}
              </motion.pre>
            ) : (
              <motion.p key="empty" className="tr-muted ic-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                {run && done ? 'Nothing. No controller turned this Ingress into configuration.' : 'Nothing yet.'}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
        <div className="tr-panel ic-get">
          <div className="tr-kicker">kubectl get ingress shop</div>
          <table>
            <thead>
              <tr>
                <th>NAME</th>
                <th>CLASS</th>
                <th>HOSTS</th>
                <th>ADDRESS</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{run ? 'shop' : '—'}</td>
                <td>{run ? shownClass : ''}</td>
                <td>{run ? 'shop.example.com' : ''}</td>
                <td className={programmed ? 'tr-good' : undefined}>{programmed ? ADDRESS : ''}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
