import { motion } from 'motion/react'
import { useState } from 'react'

const combos = [
  {
    id: 'role-rb',
    role: 'Role',
    binding: 'RoleBinding',
    reach: ['shop'],
    note: 'A Role lives in one namespace, and a RoleBinding in the same namespace grants it there. Nodes are cluster-scoped, so a rule about nodes in a Role never matches anything.',
  },
  {
    id: 'cr-rb',
    role: 'ClusterRole',
    binding: 'RoleBinding',
    reach: ['shop'],
    note: 'A RoleBinding can point at a ClusterRole. The rules come from the shared ClusterRole, but they only apply in the binding’s namespace. Define a role once and bind it in each namespace that needs it.',
  },
  {
    id: 'cr-crb',
    role: 'ClusterRole',
    binding: 'ClusterRoleBinding',
    reach: ['shop', 'dev', 'kube-system', 'cluster'],
    note: 'A ClusterRoleBinding grants the ClusterRole everywhere: in every namespace, including ones created later, and on cluster-scoped resources such as nodes.',
  },
  {
    id: 'role-crb',
    role: 'Role',
    binding: 'ClusterRoleBinding',
    reach: [],
    note: 'Not allowed. A ClusterRoleBinding can only refer to a ClusterRole, so the API server rejects this binding.',
  },
] as const

const places = [
  { id: 'shop', label: 'namespace shop', items: ['pods', 'secrets'] },
  { id: 'dev', label: 'namespace dev', items: ['pods', 'secrets'] },
  { id: 'kube-system', label: 'namespace kube-system', items: ['pods', 'secrets'] },
  { id: 'cluster', label: 'cluster-scoped', items: ['nodes'] },
] as const

/**
 * The four ways to pair a role with a binding, and where each one's rules reach. Lessons use it as <RbacScope />.
 */
export function RbacScope() {
  const [id, setId] = useState<(typeof combos)[number]['id']>('role-rb')
  const combo = combos.find((c) => c.id === id)!
  const invalid = combo.id === 'role-crb'

  return (
    <div className="dg sx rs">
      <div className="rs-combos" role="radiogroup" aria-label="Role and binding">
        {combos.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={c.id === id} className={`rs-combo${c.id === id ? ' is-on' : ''}${c.id === 'role-crb' ? ' is-bad' : ''}`} onClick={() => setId(c.id)}>
            <span>{c.role}</span>
            <small>
              {`+\u00a0${c.binding.replace('RoleBinding', '')}`}
              <wbr />
              RoleBinding
            </small>
          </button>
        ))}
      </div>

      <div className="rs-rule sx-panel">
        <span className="sx-kind">{combo.role}</span> <b>reader</b>
        <code>
          {'rules: get, list on pods, secrets, nodes'}
        </code>
        <span className="rs-via">
          granted by a <b>{combo.binding}</b>
          {combo.binding === 'RoleBinding' ? ' in shop' : ''}
        </span>
      </div>

      <div className={`rs-places${invalid ? ' is-invalid' : ''}`}>
        {places.map((p, i) => {
          const lit = (combo.reach as readonly string[]).includes(p.id)
          return (
            <motion.div
              key={`${id}-${p.id}`}
              className={`rs-place${lit ? ' is-lit' : ''}${p.id === 'cluster' ? ' is-cluster' : ''}`}
              initial={{ opacity: 0.4 }}
              animate={{ opacity: 1 }}
              transition={{ delay: lit ? i * 0.1 : 0, duration: 0.35 }}
            >
              <div className="rs-place-label">{p.label}</div>
              <div className="rs-items">
                {p.items.map((it) => (
                  <span key={it} className="rs-item">
                    {it}
                  </span>
                ))}
              </div>
            </motion.div>
          )
        })}
      </div>

      <p className={`dg-note${invalid ? ' sx-bad' : ''}`} aria-live="polite">
        {combo.note}
      </p>
    </div>
  )
}
