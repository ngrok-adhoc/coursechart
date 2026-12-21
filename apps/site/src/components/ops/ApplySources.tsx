import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Chips } from './ui'

type Source = 'file' | 'dir' | 'url' | 'stdin'

interface Doc {
  kind: string
  name: string
  from: string
  resource: string
}

const DOCS: Doc[] = [
  { kind: 'Deployment', name: 'web', from: 'web.yaml', resource: 'deployment.apps/web' },
  { kind: 'Service', name: 'web', from: 'web.yaml', resource: 'service/web' },
  { kind: 'ConfigMap', name: 'web-config', from: 'config.yaml', resource: 'configmap/web-config' },
  { kind: 'HorizontalPodAutoscaler', name: 'web', from: 'base/hpa.yaml', resource: 'horizontalpodautoscaler.autoscaling/web' },
]

const URL = 'https://raw.githubusercontent.com/acme/web/v2.4/deploy/web.yaml'

/**
 * Where `kubectl apply -f` gets its YAML from: a file, a directory, a URL or stdin. Shows the bytes being read,
 * split into documents at ---, and applied one object at a time. Lessons use it as <ApplySources />.
 */
export function ApplySources() {
  const [source, setSource] = useState<Source>('file')
  const [recursive, setRecursive] = useState(false)
  const [again, setAgain] = useState(false)
  const [run, setRun] = useState(0)

  const files =
    source === 'dir'
      ? [
          { name: 'k8s/web.yaml', read: true },
          { name: 'k8s/config.yaml', read: true },
          { name: 'k8s/README.md', read: false, why: 'not .yaml, .yml or .json' },
          { name: 'k8s/base/hpa.yaml', read: recursive, why: 'in a subdirectory: needs -R' },
        ]
      : []
  const docs = source === 'dir' ? DOCS.filter((d) => d.from !== 'base/hpa.yaml' || recursive) : DOCS.slice(0, 2)

  const command =
    source === 'file'
      ? 'kubectl apply -f web.yaml'
      : source === 'dir'
        ? `kubectl apply -f k8s/${recursive ? ' -R' : ''}`
        : source === 'url'
          ? `kubectl apply -f ${URL}`
          : "kubectl apply -f - <<'EOF'"

  const pick = (s: Source) => {
    setSource(s)
    setRun((r) => r + 1)
  }
  const rerun = (fn: () => void) => {
    fn()
    setRun((r) => r + 1)
  }

  return (
    <div className="dg ops ops-apply">
      <Chips label="Source" value={source} options={['file', 'dir', 'url', 'stdin'] as const} onChange={pick} format={(s) => ({ file: 'a file', dir: 'a directory', url: 'a URL', stdin: 'stdin (heredoc)' })[s]} />

      <div className="ops-term ops-prompt-only">
        <span className="ops-dollar">$</span> {command}
        {source === 'stdin' && (
          <span className="ops-muted">
            {'\n'}apiVersion: apps/v1{'\n'}kind: Deployment{'\n'}…{'\n'}---{'\n'}apiVersion: v1{'\n'}kind: Service{'\n'}…{'\n'}EOF
          </span>
        )}
      </div>

      <div className="ops-pipe" key={run}>
        <Stage n={1} title="Read" delay={0}>
          {source === 'file' && <div className="ops-src"><i>file</i> web.yaml, from your disk</div>}
          {source === 'dir' &&
            files.map((f) => (
              <div key={f.name} className={`ops-src${f.read ? '' : ' is-skip'}`}>
                <i>{f.read ? 'file' : 'skip'}</i> {f.name}
                {!f.read && <em>{f.why}</em>}
              </div>
            ))}
          {source === 'url' && (
            <>
              <div className="ops-src"><i>https</i> GET {URL.replace('https://', '')}</div>
              <div className="ops-src is-note">kubectl downloads it from your machine, then applies it like a file</div>
            </>
          )}
          {source === 'stdin' && (
            <>
              <div className="ops-src"><i>stdin</i> the shell feeds every line up to EOF into kubectl</div>
              <div className="ops-src is-note">- means “read stdin”. No file is written anywhere.</div>
            </>
          )}
        </Stage>

        <Stage n={2} title="Split at ---" delay={0.35}>
          {docs.map((d, i) => (
            <motion.div key={d.kind} className="ops-doc" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + i * 0.12 }}>
              <span>{d.kind}</span>
              <b>{d.name}</b>
            </motion.div>
          ))}
        </Stage>

        <Stage n={3} title="One request per object" delay={0.8}>
          {docs.map((d, i) => {
            const verb = again ? (d.kind === 'ConfigMap' ? 'configured' : 'unchanged') : 'created'
            return (
              <motion.div key={d.kind} className={`ops-res is-${verb}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1 + i * 0.18 }}>
                {d.resource} {verb}
              </motion.div>
            )
          })}
        </Stage>
      </div>

      <div className="dg-controls">
        {source === 'dir' && (
          <label className="dg-field dg-check">
            <input type="checkbox" checked={recursive} onChange={(e) => rerun(() => setRecursive(e.target.checked))} />
            <span>-R</span>
          </label>
        )}
        <label className="dg-field dg-check">
          <input type="checkbox" checked={again} onChange={(e) => rerun(() => setAgain(e.target.checked))} />
          <span>Run it a second time, after editing the ConfigMap</span>
        </label>
      </div>
    </div>
  )
}

function Stage({ n, title, delay, children }: { n: number; title: string; delay: number; children: React.ReactNode }) {
  return (
    <motion.div className="ops-pipe-stage" initial={{ opacity: 0.25 }} animate={{ opacity: 1 }} transition={{ delay, duration: 0.3 }}>
      <div className="ops-pipe-head">
        <motion.span className="ops-pipe-n" initial={{ boxShadow: '0 0 0px 0px var(--cc-accent)' }} animate={{ boxShadow: ['0 0 0px 0px var(--cc-accent)', '0 0 16px 3px var(--cc-accent)', '0 0 10px -2px var(--cc-accent)'] }} transition={{ delay, duration: 0.6 }}>
          {n}
        </motion.span>
        {title}
      </div>
      <AnimatePresence>{children}</AnimatePresence>
    </motion.div>
  )
}
