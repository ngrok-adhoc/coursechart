import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type Field = 'hostNetwork' | 'runAsNonRoot' | 'seccomp' | 'privileged' | 'noEscalation' | 'dropAll' | 'addNetAdmin' | 'hostPath'
type Level = 'privileged' | 'baseline' | 'restricted'
type Spec = Record<Field, boolean>

const LEVELS: Level[] = ['privileged', 'baseline', 'restricted']

/** The checks the built-in admission controller runs, in its own wording, for the fields this figure can toggle. */
function violations(s: Spec, level: Level): string[] {
  if (level === 'privileged') return []
  const out: string[] = []
  if (s.hostNetwork) out.push('host namespaces (hostNetwork=true)')
  if (s.privileged) out.push('privileged (container "web" must not set securityContext.privileged=true)')
  if (level === 'baseline') {
    if (s.addNetAdmin) out.push('non-default capabilities (container "web" must not include "NET_ADMIN" in securityContext.capabilities.add)')
    if (s.hostPath) out.push('hostPath volumes (volume "host")')
    return out
  }
  if (s.hostPath) out.push('restricted volume types (volume "host" uses restricted volume type "hostPath")')
  if (!s.noEscalation) out.push('allowPrivilegeEscalation != false (container "web" must set securityContext.allowPrivilegeEscalation=false)')
  const caps = [!s.dropAll && 'container "web" must set securityContext.capabilities.drop=["ALL"]', s.addNetAdmin && 'container "web" must not include "NET_ADMIN" in securityContext.capabilities.add'].filter(Boolean)
  if (caps.length) out.push(`unrestricted capabilities (${caps.join('; ')})`)
  if (!s.runAsNonRoot) out.push('runAsNonRoot != true (pod or container "web" must set securityContext.runAsNonRoot=true)')
  if (!s.seccomp) out.push('seccompProfile (pod or container "web" must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")')
  return out
}

interface Line {
  text: string
  indent: number
  field?: Field
}

function manifest(kind: 'Pod' | 'Deployment'): Line[] {
  const d = kind === 'Deployment' ? 4 : 0
  const head: Line[] =
    kind === 'Pod'
      ? [
          { text: 'apiVersion: v1', indent: 0 },
          { text: 'kind: Pod', indent: 0 },
          { text: 'metadata: { name: web }', indent: 0 },
          { text: 'spec:', indent: 0 },
        ]
      : [
          { text: 'apiVersion: apps/v1', indent: 0 },
          { text: 'kind: Deployment', indent: 0 },
          { text: 'metadata: { name: web }', indent: 0 },
          { text: 'spec:', indent: 0 },
          { text: 'template:', indent: 1 },
          { text: 'spec:', indent: 2 },
        ]
  const i = d ? 3 : 1
  return [
    ...head,
    { text: 'hostNetwork: true', indent: i, field: 'hostNetwork' },
    { text: 'securityContext:', indent: i },
    { text: 'runAsNonRoot: true', indent: i + 1, field: 'runAsNonRoot' },
    { text: 'seccompProfile: { type: RuntimeDefault }', indent: i + 1, field: 'seccomp' },
    { text: 'containers:', indent: i },
    { text: '- name: web', indent: i },
    { text: '  image: nginx:1.27', indent: i },
    { text: '  securityContext:', indent: i },
    { text: 'privileged: true', indent: i + 2, field: 'privileged' },
    { text: 'allowPrivilegeEscalation: false', indent: i + 2, field: 'noEscalation' },
    { text: 'capabilities:', indent: i + 2 },
    { text: 'drop: [ALL]', indent: i + 3, field: 'dropAll' },
    { text: 'add: [NET_ADMIN]', indent: i + 3, field: 'addNetAdmin' },
    { text: 'volumes: [{ name: host, hostPath: { path: / } }]', indent: i, field: 'hostPath' },
  ]
}

const clash: Partial<Record<Field, Field>> = { privileged: 'noEscalation', noEscalation: 'privileged' }

/**
 * Pod Security Admission at work: set a namespace's enforce, warn and audit levels, tap lines of a pod spec on or off,
 * and see what kubectl answers for a bare Pod or a Deployment. Lessons use it as <PodSecurityCheck />.
 */
export function PodSecurityCheck() {
  const [spec, setSpec] = useState<Spec>({ hostNetwork: false, runAsNonRoot: false, seccomp: false, privileged: false, noEscalation: false, dropAll: false, addNetAdmin: false, hostPath: false })
  const [enforce, setEnforce] = useState<Level>('baseline')
  const [warn, setWarn] = useState<Level>('restricted')
  const [audit, setAudit] = useState<Level>('restricted')
  const [kind, setKind] = useState<'Pod' | 'Deployment'>('Pod')

  const toggle = (f: Field) => {
    const other = clash[f]
    setSpec((s) => ({ ...s, [f]: !s[f], ...(other && !s[f] ? { [other]: false } : {}) }))
  }

  const v = { enforce: violations(spec, enforce), warn: violations(spec, warn), audit: violations(spec, audit) }
  const lines = manifest(kind)
  const key = JSON.stringify([spec, enforce, warn, audit, kind])

  const out: { text: string; tone?: 'bad' | 'warn' | 'good' | 'muted' }[] = [{ text: '$ kubectl apply -f web.yaml', tone: 'muted' }]
  if (v.warn.length) out.push({ text: `Warning: would violate PodSecurity "${warn}:latest": ${v.warn.join(', ')}`, tone: 'warn' })
  if (kind === 'Pod') {
    if (v.enforce.length) out.push({ text: `Error from server (Forbidden): error when creating "web.yaml": pods "web" is forbidden: violates PodSecurity "${enforce}:latest": ${v.enforce.join(', ')}`, tone: 'bad' })
    else out.push({ text: 'pod/web created', tone: 'good' })
  } else {
    out.push({ text: 'deployment.apps/web created', tone: 'good' })
    out.push({ text: '$ kubectl get events --field-selector reason=FailedCreate', tone: 'muted' })
    if (v.enforce.length) out.push({ text: `Warning  FailedCreate  replicaset/web-6c9d7  Error creating: pods "web-6c9d7-x2k4q" is forbidden: violates PodSecurity "${enforce}:latest": ${v.enforce.join(', ')}`, tone: 'bad' })
    else out.push({ text: 'No resources found in team-a namespace.', tone: 'muted' })
  }

  return (
    <div className="dg sx ps">
      <div className="sx-panel ps-labels">
        <div className="sx-caption">namespace team-a labels</div>
        <Segment label="pod-security.kubernetes.io/enforce" value={enforce} options={LEVELS} onChange={setEnforce} />
        <Segment label="pod-security.kubernetes.io/warn" value={warn} options={LEVELS} onChange={setWarn} />
        <Segment label="pod-security.kubernetes.io/audit" value={audit} options={LEVELS} onChange={setAudit} />
      </div>

      <div className="ps-main">
        <div className="sx-code ps-yaml">
          <div className="ps-yaml-head">
            <Segment label="apply a" value={kind} options={['Pod', 'Deployment'] as const} onChange={setKind} />
            <span className="sx-hint">tap a highlighted line to add or remove it</span>
          </div>
          {lines.map((l, n) =>
            l.field ? (
              <button key={n} type="button" className={`ps-line is-toggle${spec[l.field] ? ' is-on' : ''}`} style={{ paddingLeft: `${l.indent * 2 + 2}ch` }} onClick={() => toggle(l.field!)} aria-pressed={spec[l.field]}>
                {spec[l.field] ? l.text : `# ${l.text}`}
              </button>
            ) : (
              <div key={n} className="ps-line" style={{ paddingLeft: `${l.indent * 2 + 2}ch` }}>
                {l.text}
              </div>
            ),
          )}
        </div>

        <div className="ps-ladder" key={`ladder-${key}`}>
          {LEVELS.map((lvl, n) => {
            const list = violations(spec, lvl)
            const modes = (['enforce', 'warn', 'audit'] as const).filter((m) => ({ enforce, warn, audit })[m] === lvl)
            return (
              <motion.div key={lvl} className={`sx-panel ps-level ${list.length ? 'is-fail' : 'is-pass'}`} initial={{ opacity: 0.5, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: n * 0.08 }}>
                <div className="ps-level-head">
                  <b>{lvl}</b>
                  <span>{list.length ? `${list.length} violation${list.length > 1 ? 's' : ''}` : 'passes'}</span>
                </div>
                <div className="ps-modes">
                  {modes.map((m) => (
                    <span key={m} className={`ps-mode is-${m}`}>
                      {m}
                    </span>
                  ))}
                </div>
                <ul>
                  {list.map((x) => (
                    <li key={x}>{x.split(' (')[0]}</li>
                  ))}
                </ul>
              </motion.div>
            )
          })}
        </div>
      </div>

      <ol className="sx-term" key={`term-${key}`} aria-live="polite">
        {out.map((l, n) => (
          <motion.li key={n} className={l.tone ? `is-${l.tone}` : undefined} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: n * 0.18 }}>
            {l.text}
          </motion.li>
        ))}
        {v.audit.length > 0 && (
          <motion.li className="is-muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: out.length * 0.18 }}>
            # audit log: pod-security.kubernetes.io/audit-violations records {v.audit.length} {audit} violation{v.audit.length > 1 ? 's' : ''}
          </motion.li>
        )}
      </ol>
    </div>
  )
}
