import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

interface Rule {
  apiGroup: string
  resources: string[]
  verbs: string[]
}
interface Subject {
  kind: 'User' | 'Group' | 'ServiceAccount'
  name: string
}
interface Binding {
  kind: 'RoleBinding' | 'ClusterRoleBinding'
  name: string
  namespace?: string
  role: { kind: 'Role' | 'ClusterRole'; name: string }
  subjects: Subject[]
}

const READ = ['get', 'list', 'watch']
const ALL = ['get', 'list', 'watch', 'create', 'update', 'patch', 'delete']

const roles: Record<string, Rule[]> = {
  'Role shop/pod-reader': [{ apiGroup: '', resources: ['pods', 'pods/log'], verbs: READ }],
  'Role dev/deployer': [
    { apiGroup: 'apps', resources: ['deployments'], verbs: ALL },
    { apiGroup: '', resources: ['pods', 'pods/log'], verbs: READ },
  ],
  'ClusterRole view': [
    { apiGroup: '', resources: ['pods', 'pods/log', 'services', 'configmaps'], verbs: READ },
    { apiGroup: 'apps', resources: ['deployments'], verbs: READ },
  ],
  'ClusterRole secret-reader': [{ apiGroup: '', resources: ['secrets'], verbs: READ }],
}

const bindings: Binding[] = [
  { kind: 'RoleBinding', name: 'read-pods', namespace: 'shop', role: { kind: 'Role', name: 'pod-reader' }, subjects: [{ kind: 'User', name: 'jane' }] },
  { kind: 'RoleBinding', name: 'ci-deploy', namespace: 'dev', role: { kind: 'Role', name: 'deployer' }, subjects: [{ kind: 'Group', name: 'ci' }] },
  { kind: 'RoleBinding', name: 'web-view', namespace: 'shop', role: { kind: 'ClusterRole', name: 'view' }, subjects: [{ kind: 'ServiceAccount', name: 'shop/web' }] },
  { kind: 'ClusterRoleBinding', name: 'sre-secrets', role: { kind: 'ClusterRole', name: 'secret-reader' }, subjects: [{ kind: 'Group', name: 'sre' }] },
]

const people = {
  jane: { user: 'jane', groups: ['system:authenticated'], as: '--as jane' },
  ci: { user: 'ci-runner', groups: ['ci', 'system:authenticated'], as: '--as ci-runner --as-group ci' },
  web: {
    user: 'system:serviceaccount:shop:web',
    groups: ['system:serviceaccounts', 'system:serviceaccounts:shop', 'system:authenticated'],
    as: '--as system:serviceaccount:shop:web',
  },
  sam: { user: 'sam', groups: ['sre', 'system:authenticated'], as: '--as sam --as-group sre' },
} as const
type Who = keyof typeof people

const verbs = ['get', 'list', 'create', 'delete'] as const
const resources = ['pods', 'pods/log', 'deployments', 'secrets'] as const
const namespaces = ['shop', 'dev'] as const
const groupOf = (r: string) => (r === 'deployments' ? 'apps' : '')

function roleKey(b: Binding) {
  return b.role.kind === 'Role' ? `Role ${b.namespace}/${b.role.name}` : `ClusterRole ${b.role.name}`
}

function subjectMatches(s: Subject, who: Who) {
  const p = people[who]
  if (s.kind === 'User') return s.name === p.user
  if (s.kind === 'Group') return (p.groups as readonly string[]).includes(s.name)
  const [ns, name] = s.name.split('/')
  return p.user === `system:serviceaccount:${ns}:${name}`
}

function subjectLabel(s: Subject) {
  return s.kind === 'ServiceAccount' ? `ServiceAccount ${s.name.replace('/', ':')}` : `${s.kind} ${s.name}`
}

/**
 * An RBAC authorizer you can question: pick who asks, a verb, a resource and a namespace, and watch every binding get checked
 * for subject, scope and rule. Lessons use it as <RbacCheck />.
 */
export function RbacCheck() {
  const [who, setWho] = useState<Who>('jane')
  const [verb, setVerb] = useState<(typeof verbs)[number]>('list')
  const [resource, setResource] = useState<(typeof resources)[number]>('pods')
  const [ns, setNs] = useState<(typeof namespaces)[number]>('shop')

  const apiGroup = groupOf(resource)
  const rows = bindings.map((b) => {
    const subject = b.subjects.some((s) => subjectMatches(s, who))
    const scope = b.kind === 'ClusterRoleBinding' || b.namespace === ns
    const rule = roles[roleKey(b)].find((r) => r.apiGroup === apiGroup && r.resources.includes(resource) && r.verbs.includes(verb))
    return { b, subject, scope, rule, allows: subject && scope && !!rule }
  })
  const winner = rows.find((r) => r.allows)
  const key = `${who}-${verb}-${resource}-${ns}`

  return (
    <div className="dg sx rb">
      <div className="sx-controls">
        <Segment label="as" value={who} options={Object.keys(people) as Who[]} onChange={setWho} format={(w) => (w === 'web' ? 'web pod' : w === 'ci' ? 'ci-runner' : w)} />
        <Segment label="verb" value={verb} options={verbs} onChange={setVerb} />
        <Segment label="resource" value={resource} options={resources} onChange={setResource} />
        <Segment label="-n" value={ns} options={namespaces} onChange={setNs} />
      </div>

      <div className="sx-panel rb-request">
        <code className="rb-cmd">
          <span className="sx-prompt">$</span> kubectl auth can-i {verb} {resource} -n {ns} {people[who].as}
        </code>
        <dl className="rb-attrs">
          <dt>user</dt>
          <dd>{people[who].user}</dd>
          <dt>groups</dt>
          <dd>{people[who].groups.join(', ')}</dd>
          <dt>request</dt>
          <dd>
            {verb} {apiGroup ? `${apiGroup}/` : ''}
            {resource} in namespace {ns}
          </dd>
        </dl>
      </div>

      <ol className="rb-bindings" key={key}>
        {rows.map((r, i) => (
          <motion.li
            key={r.b.name}
            className={`sx-panel rb-binding${r.allows ? ' is-allow' : ''}`}
            initial={{ opacity: 0.35, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.12, duration: 0.3 }}
          >
            <div className="rb-head">
              <span className="sx-kind">{r.b.kind}</span>
              <b>
                {r.b.namespace ? `${r.b.namespace}/` : ''}
                {r.b.name}
              </b>
              <span className="rb-arrow">
                → {r.b.role.kind} {r.b.role.name}
              </span>
            </div>
            <div className="rb-subjects">{r.b.subjects.map(subjectLabel).join(', ')}</div>
            <div className="rb-checks">
              <Check delay={i * 0.12 + 0.1} ok={r.subject} label={r.subject ? 'subject matches' : 'not this subject'} />
              <Check delay={i * 0.12 + 0.18} ok={r.scope} label={r.b.kind === 'ClusterRoleBinding' ? 'every namespace' : r.scope ? `in ${ns}` : `only ${r.b.namespace}`} />
              <Check delay={i * 0.12 + 0.26} ok={!!r.rule} label={r.rule ? 'a rule covers it' : 'no rule covers it'} />
            </div>
          </motion.li>
        ))}
      </ol>

      <motion.div
        key={`answer-${key}`}
        className={`sx-verdict ${winner ? 'is-good' : 'is-bad'}`}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: rows.length * 0.12 + 0.25 }}
        aria-live="polite"
      >
        <b>{winner ? 'yes' : 'no'}</b>
        <span>
          {winner
            ? `Allowed by ${winner.b.kind} ${winner.b.name}. Its ${winner.b.role.kind} grants ${winner.rule!.verbs.join(', ')} on ${winner.rule!.resources.join(', ')}.`
            : 'No binding grants it. RBAC has no deny rules: anything not allowed is refused with 403 Forbidden.'}
        </span>
      </motion.div>
    </div>
  )
}

function Check({ ok, label, delay }: { ok: boolean; label: string; delay: number }) {
  return (
    <motion.span className={`rb-check ${ok ? 'is-ok' : 'is-no'}`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay, duration: 0.2 }}>
      <i aria-hidden>{ok ? '✓' : '✕'}</i>
      {label}
    </motion.span>
  )
}
