import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type Type = 'Unconfined' | 'RuntimeDefault' | 'Localhost'
type RuleId = 'file' | 'denyWrite' | 'tmp' | 'network'
type Rules = Record<RuleId, boolean>

const ruleText: Record<RuleId, [string, string]> = {
  file: ['file,', 'allow every file operation'],
  denyWrite: ['deny /** w,', 'deny writes anywhere'],
  tmp: ['/tmp/** rw,', 'allow reads and writes under /tmp'],
  network: ['network inet tcp,', 'allow TCP over IPv4'],
}

interface Action {
  cmd: string
  op: 'read' | 'write' | 'net'
  path: string
  denied: string
  log: string
}

const actions: Action[] = [
  { cmd: 'cat /etc/hostname', op: 'read', path: '/etc/hostname', denied: "cat: can't open '/etc/hostname': Permission denied", log: 'operation="open" name="/etc/hostname" requested_mask="r"' },
  { cmd: 'touch /tmp/test', op: 'write', path: '/tmp/test', denied: 'touch: /tmp/test: Permission denied', log: 'operation="mknod" name="/tmp/test" requested_mask="c"' },
  { cmd: 'echo ok > /data/log', op: 'write', path: '/data/log', denied: "sh: can't create /data/log: Permission denied", log: 'operation="mknod" name="/data/log" requested_mask="c"' },
  { cmd: 'wget -q http://api:8080/', op: 'net', path: '', denied: 'wget: Permission denied', log: 'operation="create" family="inet" sock_type="stream"' },
]

/** ok, refused by an explicit deny rule (which AppArmor doesn't log), or refused because no rule allows it (which it logs). */
function check(a: Action, r: Rules): 'ok' | 'deny' | 'none' {
  if (a.op === 'net') return r.network ? 'ok' : 'none'
  // Deny rules win over every allow rule, however specific.
  if (a.op === 'write' && r.denyWrite) return 'deny'
  return r.file || (r.tmp && a.path.startsWith('/tmp/')) ? 'ok' : 'none'
}

const PROFILE = 'k8s-apparmor-example-deny-write'

/**
 * A container under AppArmor. Pick the profile type, edit the rules of a custom profile from the kubernetes.io tutorial,
 * and see which commands the kernel lets through and what it logs. Lessons use it as <AppArmorLab />.
 */
export function AppArmorLab() {
  const [type, setType] = useState<Type>('Localhost')
  const [rules, setRules] = useState<Rules>({ file: true, denyWrite: true, tmp: false, network: false })
  const [loaded, setLoaded] = useState(true)

  const local = type === 'Localhost'
  const refused = local && !loaded
  const results = actions.map((a) => {
    const why = local ? check(a, rules) : 'ok'
    return { a, why, ok: why === 'ok' }
  })
  const quiet = results.some((r) => r.why === 'deny')
  const current = type === 'Unconfined' ? 'unconfined' : type === 'RuntimeDefault' ? 'cri-containerd.apparmor.d (enforce)' : `${PROFILE} (enforce)`
  const key = JSON.stringify([type, rules, loaded])

  return (
    <div className="dg sx aa">
      <div className="sx-controls">
        <Segment label="appArmorProfile.type" value={type} options={['Unconfined', 'RuntimeDefault', 'Localhost'] as const} onChange={setType} />
        {local && (
          <label className="dg-field dg-check">
            <input type="checkbox" checked={loaded} onChange={(e) => setLoaded(e.target.checked)} />
            profile loaded on the node
          </label>
        )}
      </div>

      <div className="aa-main">
        <div className="sx-code aa-profile">
          {local ? (
            <>
              <div className="aa-line is-muted">#include &lt;tunables/global&gt;</div>
              <div className="aa-line">
                profile {PROFILE} flags=(attach_disconnected) {'{'}
              </div>
              <div className="aa-line is-in is-muted">#include &lt;abstractions/base&gt;</div>
              {(Object.keys(ruleText) as RuleId[]).map((id) => (
                <button key={id} type="button" className={`aa-line is-in is-toggle${rules[id] ? ' is-on' : ''}${id === 'denyWrite' ? ' is-deny' : ''}`} aria-pressed={rules[id]} onClick={() => setRules((r) => ({ ...r, [id]: !r[id] }))}>
                  <span>{rules[id] ? ruleText[id][0] : `# ${ruleText[id][0]}`}</span>
                  <small>{ruleText[id][1]}</small>
                </button>
              ))}
              <div className="aa-line">{'}'}</div>
            </>
          ) : (
            <div className="aa-line is-muted">
              {type === 'Unconfined'
                ? '# no profile: AppArmor doesn’t check this container'
                : '# the runtime’s default profile: ordinary file and network\n# access is allowed; mounts and writes to sensitive\n# /proc and /sys paths are denied'}
            </div>
          )}
        </div>

        <ol className="sx-term aa-term" key={key} aria-live="polite">
          {refused ? (
            <>
              <li className="is-muted">$ kubectl get pod hello-apparmor</li>
              <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                hello-apparmor 0/1 Pending
              </motion.li>
              <motion.li className="is-bad" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}>
                The kubelet won’t start a container whose profile isn’t loaded in the node’s kernel.
              </motion.li>
            </>
          ) : (
            <>
              <li>
                <span className="is-muted">$ cat /proc/1/attr/current</span>
                <span>{current}</span>
              </li>
              {results.map(({ a, ok }, n) => (
                <motion.li key={a.cmd} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + n * 0.15 }}>
                  <span className="is-muted">$ {a.cmd}</span>
                  {ok ? a.cmd.startsWith('cat') && <span>hello-apparmor</span> : <span className="is-bad">{a.denied}</span>}
                </motion.li>
              ))}
            </>
          )}
        </ol>
      </div>

      {local && !refused && (
        <ol className="sx-term aa-log" key={`log-${key}`}>
          <li className="is-muted"># node kernel log</li>
          {results
            .filter((r) => r.why === 'none')
            .map(({ a }, n) => (
              <motion.li key={a.cmd} className="is-warn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 + n * 0.15 }}>
                apparmor="DENIED" {a.log} profile="{PROFILE}"
              </motion.li>
            ))}
          {quiet && <li className="is-muted"># writes refused by deny /** w leave no entry: deny rules are silent unless written as audit deny</li>}
          {results.every((r) => r.ok) && <li className="is-muted">nothing denied</li>}
        </ol>
      )}
    </div>
  )
}
