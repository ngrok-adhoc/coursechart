import { motion } from 'motion/react'
import { useState } from 'react'
import { Chips } from './ui'

interface Pod {
  name: string
  labels: Record<string, string>
  phase: 'Running' | 'Pending' | 'Failed' | 'Succeeded'
  node: string
}

const PODS: Pod[] = [
  { name: 'web-7d9f-x2k4q', labels: { app: 'web', tier: 'stable' }, phase: 'Running', node: 'node-a' },
  { name: 'web-7d9f-p8dzm', labels: { app: 'web', tier: 'stable' }, phase: 'Running', node: 'node-b' },
  { name: 'web-5c8b-h4vns', labels: { app: 'web', tier: 'canary' }, phase: 'Pending', node: '' },
  { name: 'api-6b7f-q2z7l', labels: { app: 'api', tier: 'stable' }, phase: 'Running', node: 'node-b' },
  { name: 'api-6b7f-m9xkq', labels: { app: 'api' }, phase: 'Failed', node: 'node-a' },
  { name: 'migrate-8kq2t', labels: { 'job-name': 'migrate' }, phase: 'Succeeded', node: 'node-b' },
  { name: 'debug-shell', labels: {}, phase: 'Running', node: 'node-a' },
]

interface Query {
  flag: string
  param: string
  match?: (p: Pod) => boolean
  error?: string
  note: string
}

const QUERIES: Query[] = [
  { flag: "-l app=web", param: 'labelSelector=app%3Dweb', match: (p) => p.labels.app === 'web', note: 'Equality on one label. Pods without the label never match.' },
  {
    flag: "-l 'app in (web,api),tier!=canary'",
    param: 'labelSelector=app+in+(web,api),tier!%3Dcanary',
    match: (p) => ['web', 'api'].includes(p.labels.app) && p.labels.tier !== 'canary',
    note: 'Set-based: app is web or api, and tier is anything but canary. A pod with no tier label passes the != test.',
  },
  { flag: "-l '!tier'", param: 'labelSelector=!tier', match: (p) => !('tier' in p.labels), note: 'Existence: pods that have no tier label at all.' },
  { flag: '--field-selector status.phase!=Running', param: 'fieldSelector=status.phase!%3DRunning', match: (p) => p.phase !== 'Running', note: 'A field of the object itself, not a label you set. Handy for finding what isn’t healthy.' },
  { flag: '--field-selector spec.nodeName=node-b', param: 'fieldSelector=spec.nodeName%3Dnode-b', match: (p) => p.node === 'node-b', note: 'Everything scheduled to one node, such as before you drain it.' },
  {
    flag: '--field-selector spec.nodeName=',
    param: 'fieldSelector=spec.nodeName%3D',
    match: (p) => p.node === '',
    note: 'An empty value matches pods with no node yet: the ones the scheduler hasn’t placed.',
  },
  {
    flag: '--field-selector spec.containers[0].image=web',
    param: 'fieldSelector=spec.containers…',
    error: 'Error from server (BadRequest): Unable to find {"" "v1" "pods"} that match label selector "", field selector "spec.containers[0].image=web": field label not supported: spec.containers[0].image',
    note: 'Each kind supports only a few fields. For anything else, list everything and filter on your side with -o jsonpath or jq.',
  },
]

/**
 * Seven pods and a handful of selectors. Pick one to see which pods match, and the query string kubectl sends, so the
 * filtering happens on the API server and only matches come back.
 */
export function SelectorFilter() {
  const [i, setI] = useState(0)
  const q = QUERIES[i]
  const hits = q.match ? PODS.filter(q.match).length : 0

  return (
    <div className="dg ops ops-sel">
      <Chips label="Selector" value={String(i)} options={QUERIES.map((_, j) => String(j))} onChange={(v) => setI(Number(v))} format={(v) => QUERIES[Number(v)].flag} />

      <div className="ops-term">
        <span className="ops-muted">$ kubectl get pods {q.flag}</span>
        <span className="ops-sel-url">
          GET /api/v1/namespaces/default/pods?<b>{q.param}</b>
        </span>
      </div>

      <div className="ops-sel-table" role="table" aria-label="Pods">
        <div className="ops-sel-row is-head" role="row">
          <span>NAME</span>
          <span>LABELS</span>
          <span>PHASE</span>
          <span>NODE</span>
        </div>
        {PODS.map((p) => {
          const on = q.match?.(p) ?? false
          return (
            <motion.div key={p.name} role="row" className={`ops-sel-row${on ? ' is-on' : ''}`} animate={{ opacity: q.error ? 0.35 : on ? 1 : 0.38 }} transition={{ duration: 0.25 }}>
              <span className="ops-sel-name">{p.name}</span>
              <span className="ops-sel-labels">
                {Object.entries(p.labels).map(([k, v]) => (
                  <span key={k}>
                    {k}={v}
                  </span>
                ))}
                {!Object.keys(p.labels).length && <span className="ops-muted">none</span>}
              </span>
              <span className={p.phase === 'Running' ? undefined : 'ops-sel-warn'}>{p.phase}</span>
              <span>{p.node || '<none>'}</span>
            </motion.div>
          )
        })}
      </div>

      <div className={`ops-sel-result${q.error ? ' is-bad' : ''}`} aria-live="polite">
        {q.error ?? `The API server sends back ${hits} of ${PODS.length} pods. The rest never leave the cluster.`}
      </div>
      <p className="dg-note">{q.note}</p>
    </div>
  )
}
