import { motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'
import { Segment } from '../workloads/ui'

type Mode = 'one entry' | 'two entries'

interface Source {
  id: string
  name: string
  ns: 'monitoring' | 'shop' | 'dev'
  app: string
}

const sources: Source[] = [
  { id: 'mon-prom', name: 'prometheus', ns: 'monitoring', app: 'prometheus' },
  { id: 'mon-graf', name: 'grafana', ns: 'monitoring', app: 'grafana' },
  { id: 'shop-prom', name: 'prometheus', ns: 'shop', app: 'prometheus' },
  { id: 'shop-fe', name: 'frontend', ns: 'shop', app: 'frontend' },
  { id: 'dev-prom', name: 'prometheus', ns: 'dev', app: 'prometheus' },
]

/** The two selectors, checked the way the API reads them. A podSelector on its own only looks in the policy's namespace. */
function check(s: Source, mode: Mode) {
  const nsOk = s.ns === 'monitoring'
  const appOk = s.app === 'prometheus'
  if (mode === 'one entry') return { ns: nsOk, app: appOk, ok: nsOk && appOk, why: nsOk && appOk ? 'in monitoring and labelled app=prometheus' : !nsOk ? 'not in monitoring' : 'not labelled app=prometheus' }
  const byNs = nsOk
  const byPod = s.ns === 'shop' && appOk
  return {
    ns: nsOk,
    app: appOk,
    ok: byNs || byPod,
    why: byNs ? 'matches the namespaceSelector entry' : byPod ? 'matches the podSelector entry, which looks in shop' : appOk ? 'the podSelector entry only looks in shop' : 'matches neither entry',
  }
}

const yaml: Record<Mode, { text: string; hl?: boolean }[]> = {
  'one entry': [
    { text: 'ingress:' },
    { text: '- from:' },
    { text: '  - namespaceSelector:', hl: true },
    { text: '      matchLabels:' },
    { text: '        kubernetes.io/metadata.name: monitoring' },
    { text: '    podSelector:', hl: true },
    { text: '      matchLabels:' },
    { text: '        app: prometheus' },
  ],
  'two entries': [
    { text: 'ingress:' },
    { text: '- from:' },
    { text: '  - namespaceSelector:', hl: true },
    { text: '      matchLabels:' },
    { text: '        kubernetes.io/metadata.name: monitoring' },
    { text: '  - podSelector:', hl: true },
    { text: '      matchLabels:' },
    { text: '        app: prometheus' },
  ],
}

/**
 * The one-dash NetworkPolicy trap: the same two selectors written as one peer (AND) or two peers (OR), and which pods each
 * version lets reach the api pod. Lessons use it as <PeerSelector />.
 */
export function PeerSelector() {
  const [mode, setMode] = useState<Mode>('one entry')
  const { stage, anchor, anchors } = useAnchors(mode)
  const rows = sources.map((s) => ({ s, ...check(s, mode) }))
  const allowed = rows.filter((r) => r.ok).length

  const pod = (r: (typeof rows)[number]) => (
    <motion.div key={r.s.id} ref={anchor(r.s.id)} className={`ps2-pod${r.ok ? ' is-ok' : ' is-no'}`} layout="position">
      <b>{r.s.name}</b>
      <span className="ps2-tags">
        <i className={r.ns ? 'is-yes' : 'is-no'}>ns {r.ns ? '✓' : '✕'}</i>
        <i className={r.app ? 'is-yes' : 'is-no'}>app {r.app ? '✓' : '✕'}</i>
      </span>
      <small>{r.why}</small>
    </motion.div>
  )
  const nsBox = (ns: Source['ns'], extra?: ReactNode) => (
    <div className={`ps2-ns is-${ns}`}>
      <span className="sx-kind">namespace {ns}</span>
      {rows.filter((r) => r.s.ns === ns).map(pod)}
      {extra}
    </div>
  )

  return (
    <div className="dg sx ps2">
      <div className="ps2-top">
        <div className="ps2-left">
          <Segment label="the from list holds" value={mode} options={['one entry', 'two entries'] as const} onChange={setMode} />
          <pre className="sx-code ps2-yaml" aria-label="Ingress rule of a NetworkPolicy in namespace shop that selects app=api">
            <span className="ps2-line ps2-comment"># NetworkPolicy in shop, selecting app: api</span>
            {yaml[mode].map((l, i) => (
              <motion.span key={`${mode}-${i}`} className={l.hl ? 'ps2-line is-hl' : 'ps2-line'} initial={l.hl ? { backgroundColor: 'rgba(255,143,107,0.35)' } : false} animate={{ backgroundColor: 'rgba(255,143,107,0)' }} transition={{ duration: 1.2 }}>
                {l.text.replace(/^ +/, (sp) => '\u00a0'.repeat(sp.length))}
              </motion.span>
            ))}
          </pre>
        </div>
        <motion.div key={mode} className={`sx-verdict ${mode === 'one entry' ? 'is-good' : 'is-bad'}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} aria-live="polite">
          <b>{mode === 'one entry' ? 'and' : 'or'}</b>
          <span>
            <em>
              {allowed} of {sources.length} pods can reach api.
            </em>{' '}
            {mode === 'one entry'
              ? 'One peer with both selectors: a pod must be in a namespace labelled monitoring and carry app=prometheus.'
              : 'The extra dash makes two peers, and a pod needs to match only one: anything in monitoring, or app=prometheus pods in shop itself. A lone podSelector never looks outside the policy’s namespace, so dev’s prometheus stays out either way.'}
          </span>
        </motion.div>
      </div>

      <div className="ps2-stage" ref={stage}>
        <svg className="ps2-wires" aria-hidden>
          {rows.map((r) => {
            const d = edgePath(anchors[r.s.id], anchors.api)
            if (!d) return null
            return r.ok ? (
              <motion.path key={`${mode}-${r.s.id}`} d={d} className="ps2-wire is-ok" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }} />
            ) : (
              <path key={r.s.id} d={d} className="ps2-wire" />
            )
          })}
        </svg>
        {nsBox('monitoring')}
        {nsBox(
          'shop',
          <div ref={anchor('api')} className="ps2-pod ps2-target">
            <b>api</b>
            <small>selected by the policy · ingress on 9090</small>
          </div>,
        )}
        {nsBox('dev')}
      </div>
    </div>
  )
}
