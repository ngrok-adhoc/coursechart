import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from './ui'

type Mode = 'plain' | 'quoted' | 'escaped'

interface Var {
  /** How it is written in the file. */
  ref: string
  /** What your shell replaces it with. */
  local: string
  /** Whether you wanted your shell to expand it. */
  wanted: boolean
}

type Part = string | Var

const USER: Var = { ref: '$USER', local: 'lilith', wanted: true }
const HOST: Var = { ref: '$HOSTNAME', local: 'lilith-mbp', wanted: false }
const PID: Var = { ref: '$$', local: '48213', wanted: false }

const BODY: Part[][] = [
  ['apiVersion: v1'],
  ['kind: Pod'],
  ['metadata:'],
  ['  name: hello-', USER],
  ['spec:'],
  ['  containers:'],
  ['  - name: hello'],
  ['    image: busybox:1.36'],
  ['    command: ["sh", "-c", "echo running on ', HOST, '; sleep 3600"]'],
  ['    env:'],
  ['    - name: PASSWORD'],
  ['      value: "pa', PID, 'w0rd"'],
]

const MODES: Record<Mode, { label: string; open: string; result: string; bad: boolean; note: string }> = {
  plain: {
    label: "<<EOF",
    open: '<<EOF',
    result: 'pod/hello-lilith created',
    bad: true,
    note: 'Unquoted, your shell expands every $ before kubectl sees a byte. $USER worked, but the container now prints your laptop’s hostname, and $$ became your shell’s process ID inside the password. kubectl reports success.',
  },
  quoted: {
    label: "<<'EOF'",
    open: "<<'EOF'",
    result: 'The Pod "hello-$USER" is invalid: metadata.name: Invalid value: "hello-$USER": a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, \'-\' or \'.\', and must start and end with an alphanumeric character',
    bad: true,
    note: 'Quoting the delimiter turns expansion off for the whole body, so kubectl gets exactly what you typed. That fixes the command and the password, but now $USER is sent literally too.',
  },
  escaped: {
    label: '<<EOF + \\$',
    open: '<<EOF',
    result: 'pod/hello-lilith created',
    bad: false,
    note: 'Leave the delimiter unquoted and put a backslash before each $ that belongs to the container. Your shell expands $USER and passes the others through. If you need no expansion at all, <<\'EOF\' is simpler.',
  },
}

/**
 * Shows what your shell does to a heredoc before kubectl reads it: unquoted, quoted, or unquoted with escapes.
 * Lessons use it as <HeredocExpand />.
 */
export function HeredocExpand() {
  const [mode, setMode] = useState<Mode>('plain')
  const m = MODES[mode]

  const typed = (v: Var) => (mode === 'escaped' && !v.wanted ? v.ref.replace(/\$/g, '\\$') : v.ref)
  const expanded = (v: Var) => mode !== 'quoted' && (mode === 'plain' || v.wanted)
  const ok = (v: Var) => expanded(v) === v.wanted

  return (
    <div className="dg ops ops-heredoc">
      <Segment label="DELIMITER" value={mode} options={['plain', 'quoted', 'escaped'] as const} onChange={setMode} format={(k) => MODES[k].label} />

      <div className="ops-hd-grid">
        <div className="ops-term">
          <div className="ops-caption">You type</div>
          <pre>
            <span className="ops-dollar">$</span> kubectl apply -f - <b className="ops-hd-delim">{m.open}</b>
            {'\n'}
            {BODY.map((line, i) => (
              <span key={i}>
                {line.map((p, j) =>
                  typeof p === 'string' ? (
                    p
                  ) : (
                    <motion.span key={j + mode} className="ops-hd-var" initial={{ opacity: 0.4 }} animate={{ opacity: 1 }}>
                      {typed(p)}
                    </motion.span>
                  ),
                )}
                {'\n'}
              </span>
            ))}
            <b className="ops-hd-delim">EOF</b>
          </pre>
        </div>

        <div className="ops-hd-arrow" aria-hidden>
          <span>shell</span>
        </div>

        <div className="ops-term">
          <div className="ops-caption">kubectl reads</div>
          <pre>
            {BODY.map((line, i) => (
              <span key={i}>
                {line.map((p, j) =>
                  typeof p === 'string' ? (
                    p
                  ) : (
                    <AnimatePresence key={j} mode="wait" initial={false}>
                      <motion.span
                        key={mode + expanded(p)}
                        className={`ops-hd-out ${ok(p) ? 'is-ok' : 'is-bad'}`}
                        initial={{ opacity: 0, y: -6, filter: 'blur(3px)' }}
                        animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
                        exit={{ opacity: 0, y: 6 }}
                        transition={{ duration: 0.22, delay: 0.05 * i }}
                      >
                        {expanded(p) ? p.local : p.ref}
                      </motion.span>
                    </AnimatePresence>
                  ),
                )}
                {'\n'}
              </span>
            ))}
          </pre>
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={mode} className={`ops-patch-status${m.bad && mode === 'quoted' ? ' is-bad' : m.bad ? ' is-warn' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          {m.result}
          {mode === 'plain' && <span className="ops-hd-flag"> · but 2 values are wrong</span>}
        </motion.div>
      </AnimatePresence>

      <p className="dg-note">{m.note}</p>
    </div>
  )
}
