import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Segment, useInterval } from '../workloads/ui'

type ProfileId = 'Unconfined' | 'RuntimeDefault' | 'audit.json' | 'violation.json' | 'fine-grained.json'
type Fate = 'allow' | 'log' | 'errno' | 'kernel'

interface Call {
  name: string
  nr: number
  attack?: boolean
  /** The kernel refuses it anyway when the container lacks the capability. */
  needsCap?: string
}

const app: Call[] = [
  { name: 'execve', nr: 59 },
  { name: 'brk', nr: 12 },
  { name: 'mmap', nr: 9 },
  { name: 'openat', nr: 257 },
  { name: 'socket', nr: 41 },
  { name: 'setsockopt', nr: 54 },
  { name: 'bind', nr: 49 },
  { name: 'listen', nr: 50 },
  { name: 'accept4', nr: 288 },
  { name: 'read', nr: 0 },
  { name: 'write', nr: 1 },
]
const attack: Call[] = [
  { name: 'unshare', nr: 272, attack: true },
  { name: 'keyctl', nr: 250, attack: true },
  { name: 'io_uring_setup', nr: 425, attack: true },
  { name: 'mount', nr: 165, attack: true, needsCap: 'CAP_SYS_ADMIN' },
]

const profiles: Record<ProfileId, { json: string; note: string }> = {
  Unconfined: { json: '# no filter: every syscall reaches the kernel', note: 'No filter at all. This is what pods get when nothing sets a profile and the kubelet’s seccomp defaulting is off.' },
  RuntimeDefault: {
    json: '# the container runtime’s own profile:\n# deny by default, then allow\n# the syscalls ordinary programs use',
    note: 'The runtime’s default allowlist. Ordinary programs never notice it, but syscalls that touch unshared kernel state, like keyrings and new namespaces, fail with EPERM.',
  },
  'audit.json': { json: '{ "defaultAction": "SCMP_ACT_LOG" }', note: 'Allows everything and logs every syscall to the node’s kernel log. Use it to find out what a program needs.' },
  'violation.json': { json: '{ "defaultAction": "SCMP_ACT_ERRNO" }', note: 'Refuses every syscall, so the very first one, execve, fails and the container never starts.' },
  'fine-grained.json': {
    json: '{\n  "defaultAction": "SCMP_ACT_ERRNO",\n  "syscalls": [{\n    "names": ["accept4", "bind", "brk", "execve",\n      "listen", "mmap", "openat", "read", …],\n    "action": "SCMP_ACT_ALLOW"\n  }]\n}',
    note: 'Allows only the syscalls the server was seen making, and refuses everything else. Tight, but you have to keep the list in step with the program.',
  },
}

function fate(p: ProfileId, c: Call): Fate {
  const filtered = p === 'violation.json' || ((p === 'RuntimeDefault' || p === 'fine-grained.json') && c.attack)
  if (filtered) return 'errno'
  if (c.needsCap) return 'kernel'
  return p === 'audit.json' ? 'log' : 'allow'
}

const label: Record<Fate, string> = { allow: 'allowed', log: 'allowed, logged', errno: 'EPERM from seccomp', kernel: 'EPERM from the kernel' }

/**
 * A container's syscalls passing through its seccomp filter on their way to the kernel. Switch profiles from the
 * kubernetes.io seccomp tutorial and let an attacker loose. Lessons use it as <SyscallFilter />.
 */
export function SyscallFilter() {
  const [profile, setProfile] = useState<ProfileId>('RuntimeDefault')
  const [evil, setEvil] = useState(true)
  const [step, setStep] = useState(0)
  const [run, setRun] = useState(0)

  const calls = [...app, ...(evil ? attack : [])]
  const dies = profile === 'violation.json'
  const total = dies ? 1 : calls.length
  const shown = calls.slice(0, Math.min(step, total))

  useEffect(() => setStep(0), [profile, evil, run])
  useInterval(() => setStep((s) => s + 1), step < total ? 700 : null)

  const logs = profile === 'audit.json' ? shown.map((c) => `audit: type=1326 comm="http-echo" syscall=${c.nr} code=0x7ffc0000`) : []
  const done = step >= total

  return (
    <div className="dg sx sf">
      <div className="sx-controls">
        <Segment label="seccompProfile" value={profile} options={Object.keys(profiles) as ProfileId[]} onChange={setProfile} />
        <label className="dg-field dg-check">
          <input type="checkbox" checked={evil} onChange={(e) => setEvil(e.target.checked)} />
          an attacker gets a shell in the container
        </label>
      </div>

      <div className="sf-lanes-head" aria-hidden>
        <span>process</span>
        <span>seccomp filter</span>
        <span>kernel</span>
      </div>
      <ol className="sf-lanes" aria-live="polite">
        <AnimatePresence initial={false}>
          {shown.slice(-7).map((c) => {
            const f = fate(profile, c)
            const through = f === 'allow' || f === 'log' || f === 'kernel'
            return (
              <motion.li key={`${run}-${profile}-${evil}-${c.name}`} className={`sf-lane is-${f}${c.attack ? ' is-attack' : ''}`} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}>
                <code className="sf-name">{c.name}</code>
                <div className="sf-track">
                  <i className="sf-gate" />
                  <span className="sf-rail">
                    <motion.span
                      className="sf-chip"
                      initial={{ left: '0%' }}
                      animate={{ left: through ? ['0%', '50%', '100%'] : ['0%', '50%', '38%'] }}
                      transition={{ duration: 0.6, times: [0, 0.55, 1], ease: 'easeInOut' }}
                    />
                  </span>
                </div>
                <motion.span className="sf-result" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45 }}>
                  {label[f]}
                </motion.span>
              </motion.li>
            )
          })}
        </AnimatePresence>
        {!shown.length && <li className="dg-empty">Starting the container…</li>}
      </ol>

      <div className="sf-bottom">
        <pre className="sx-code sf-json">
          <code>{profiles[profile].json}</code>
        </pre>
        <div className="sf-side">
          <div className={`sf-status ${dies && done ? 'is-bad' : 'is-good'}`}>
            <span className="sx-caption">pod</span>
            <b>{dies ? (done ? 'CrashLoopBackOff' : 'ContainerCreating') : 'Running'}</b>
          </div>
          <p className="dg-note">{profiles[profile].note}</p>
          {logs.length > 0 && (
            <ol className="sx-term sf-log">
              {logs.slice(-3).map((l, n) => (
                <li key={`${l}-${n}`} className="is-warn">
                  {l}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" className="is-quiet" onClick={() => setRun((r) => r + 1)} disabled={!done}>
          Replay
        </button>
      </div>
    </div>
  )
}
