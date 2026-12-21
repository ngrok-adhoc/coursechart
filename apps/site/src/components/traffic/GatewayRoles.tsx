import { motion } from 'motion/react'
import { useState } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'

type From = 'Same' | 'All' | 'Selector'

interface Route {
  id: string
  namespace: string
  labelled: boolean
  hostname: string
}

const ROUTES: Route[] = [
  { id: 'status', namespace: 'infra', labelled: false, hostname: 'status.example.com' },
  { id: 'shop', namespace: 'shop', labelled: true, hostname: 'shop.example.com' },
  { id: 'blog', namespace: 'blog', labelled: false, hostname: 'blog.example.com' },
  { id: 'partner', namespace: 'shop', labelled: true, hostname: 'api.partner.io' },
]

function verdict(r: Route, from: From): { ok: boolean; reason: string; text: string } {
  const allowed = from === 'All' || (from === 'Same' && r.namespace === 'infra') || (from === 'Selector' && r.labelled)
  if (!allowed) {
    const text =
      from === 'Same' ? `The listener only takes routes from its own namespace, infra.` : `Namespace ${r.namespace} lacks the label shared-gateway-access: "true".`
    return { ok: false, reason: 'NotAllowedByListeners', text }
  }
  if (!r.hostname.endsWith('.example.com')) return { ok: false, reason: 'NoMatchingListenerHostname', text: `${r.hostname} is outside the listener's *.example.com.` }
  return { ok: true, reason: 'Accepted', text: `Attached: requests for ${r.hostname} now reach this route's backends.` }
}

const FROM_TEXT: Record<From, string> = {
  Same: 'Same: only routes in the Gateway’s own namespace. This is the default.',
  All: 'All: routes from any namespace can attach.',
  Selector: 'Selector: only namespaces whose labels match.',
}

/**
 * Gateway API's three roles: a GatewayClass, a shared Gateway, and HTTPRoutes from several namespaces. Change the
 * listener's allowedRoutes and see which routes attach and what status each one reports. Lessons use it as <GatewayRoles />.
 */
export function GatewayRoles() {
  const [from, setFrom] = useState<From>('Same')
  const [picked, setPicked] = useState('shop')
  const { stage, anchor, anchors } = useAnchors(from)
  const results = ROUTES.map((r) => ({ route: r, ...verdict(r, from) }))
  const current = results.find((r) => r.route.id === picked)!

  return (
    <div className="dg tr gr">
      <div className="dg-field">
        <span>allowedRoutes.namespaces.from</span>
        <span className="dg-segment" role="radiogroup" aria-label="allowedRoutes namespaces from">
          {(['Same', 'All', 'Selector'] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={from === f} className={from === f ? 'is-on' : undefined} onClick={() => setFrom(f)}>
              {f}
            </button>
          ))}
        </span>
      </div>
      <p className="dg-note">{FROM_TEXT[from]}</p>

      <div className="gr-stage" ref={stage}>
        <svg className="tr-wires" aria-hidden>
          <path d={edgePath(anchors.class, anchors.gw)} className="tr-wire" />
          {results.map((r) => (
            <path key={r.route.id} d={edgePath(anchors.gw, anchors[r.route.id])} className={`tr-wire gr-wire${r.ok ? '' : ' is-bad'}`} />
          ))}
        </svg>

        <div className="gr-role tr-kicker">infrastructure provider</div>
        <div className="gr-obj gr-class" ref={anchor('class')}>
          <span className="gr-kind">GatewayClass</span>
          <code>example-lb</code>
          <small>controllerName: example.com/gateway-controller</small>
        </div>

        <div className="gr-role tr-kicker">cluster operator</div>
        <div className="gr-obj gr-gw" ref={anchor('gw')}>
          <span className="gr-kind">Gateway · ns infra</span>
          <code>public</code>
          <small>listener https :443 · *.example.com</small>
        </div>

        <div className="gr-role tr-kicker">app developers</div>
        <div className="gr-routes">
          {results.map((r) => (
            <motion.button
              key={r.route.id}
              type="button"
              ref={anchor(r.route.id)}
              className={`gr-obj gr-route${r.ok ? ' is-ok' : ' is-no'}${picked === r.route.id ? ' is-picked' : ''}`}
              onClick={() => setPicked(r.route.id)}
              animate={{ opacity: r.ok ? 1 : 0.7 }}
            >
              <span className="gr-kind">
                HTTPRoute · ns {r.route.namespace}
                {r.route.labelled && <i title='label shared-gateway-access: "true"'>●</i>}
              </span>
              <code>{r.route.id}</code>
              <small>{r.route.hostname}</small>
              <span className="gr-status">{r.ok ? 'Accepted' : r.reason.replace(/(?<=[a-z])(?=[A-Z])/g, '\u200b')}</span>
            </motion.button>
          ))}
        </div>
      </div>

      <div className="gr-out">
        <pre className="tr-code" aria-label="Gateway listener">
          <span className="k">listeners</span>:{'\n'}- <span className="k">name</span>: https{'\n'}  <span className="k">protocol</span>: HTTPS{'\n'}  <span className="k">port</span>: <span className="n">443</span>
          {'\n'}  <span className="k">hostname</span>: <span className="s">"*.example.com"</span>
          {'\n'}  <span className="k">allowedRoutes</span>:{'\n'}    <span className="k">namespaces</span>:{'\n'}      <span className="k">from</span>: <span className="hl">{from}</span>
          {from === 'Selector' && (
            <>
              {'\n'}      <span className="k">selector</span>:{'\n'}        <span className="k">matchLabels</span>:{'\n'}          <span className="k">shared-gateway-access</span>: <span className="s">"true"</span>
            </>
          )}
        </pre>
        <div className={`tr-panel gr-detail${current.ok ? ' is-ok' : ' is-no'}`} aria-live="polite">
          <div className="tr-kicker">HTTPRoute {current.route.id} · status.parents[0].conditions</div>
          <code className="gr-cond">
            type: Accepted{'\n'}status: "{current.ok ? 'True' : 'False'}"{'\n'}reason: {current.reason}
          </code>
          <p>{current.text}</p>
        </div>
      </div>
    </div>
  )
}
