import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

interface Cluster {
  name: string
  server: string
  ca: string
}
interface User {
  name: string
  auth: string
  /** How kubectl proves who you are, in a few words. */
  proves: string
}
interface Context {
  name: string
  cluster: string
  user: string
  namespace?: string
}

const CLUSTERS: Cluster[] = [
  { name: 'prod-eu', server: 'https://prod-eu.example.com:6443', ca: 'certificate-authority-data: LS0tLS1C…' },
  { name: 'staging', server: 'https://10.20.0.8:6443', ca: 'certificate-authority-data: LS0tLS1C…' },
  { name: 'kind-dev', server: 'https://127.0.0.1:41539', ca: 'certificate-authority-data: LS0tLS1C…' },
]

const USERS: User[] = [
  { name: 'alice-sso', auth: 'exec: { command: cloud-login }', proves: 'a token from the cloud-login plugin' },
  { name: 'alice-cert', auth: 'client-certificate-data: LS0t…', proves: 'a client certificate' },
  { name: 'kind-admin', auth: 'client-certificate-data: LS0t…', proves: 'a client certificate' },
]

const START: Context[] = [
  { name: 'prod', cluster: 'prod-eu', user: 'alice-sso', namespace: 'payments' },
  { name: 'prod-system', cluster: 'prod-eu', user: 'alice-sso', namespace: 'kube-system' },
  { name: 'staging', cluster: 'staging', user: 'alice-cert', namespace: 'payments' },
  { name: 'kind', cluster: 'kind-dev', user: 'kind-admin' },
]

const NAMESPACES = ['payments', 'kube-system', 'default']

interface Line {
  id: string
  d: string
}

/**
 * A kubeconfig with three clusters, three users and four contexts. Switch the current context, or override it
 * for one command with --context and -n, and see which server, credentials and namespace kubectl ends up using.
 * Lessons use it as <KubeconfigExplorer />.
 */
export function KubeconfigExplorer() {
  const [contexts, setContexts] = useState(START)
  const [current, setCurrent] = useState('prod')
  const [ctxFlag, setCtxFlag] = useState<string | null>(null)
  const [nsFlag, setNsFlag] = useState<string | null>(null)
  const [log, setLog] = useState<{ id: number; cmd: string; out: string }>({ id: 0, cmd: 'kubectl config current-context', out: 'prod' })

  const ctx = contexts.find((c) => c.name === (ctxFlag ?? current))!
  const cluster = CLUSTERS.find((c) => c.name === ctx.cluster)!
  const user = USERS.find((u) => u.name === ctx.user)!
  const namespace = nsFlag ?? ctx.namespace ?? 'default'
  const nsFrom = nsFlag ? '-n flag' : ctx.namespace ? `context ${ctx.name}` : 'nothing set, so default'

  const say = (cmd: string, out: string) => setLog((l) => ({ id: l.id + 1, cmd, out }))

  const use = (name: string) => {
    if (name === current) return
    setCurrent(name)
    say(`kubectl config use-context ${name}`, `Switched to context "${name}".`)
  }

  const setNamespace = (ns: string) => {
    const name = current
    setContexts((list) => list.map((c) => (c.name === name ? { ...c, namespace: ns } : c)))
    say(`kubectl config set-context --current --namespace=${ns}`, `Context "${name}" modified.`)
  }

  // Connector lines from the resolved context to its cluster and user, measured from the laid-out cards.
  const body = useRef<HTMLDivElement>(null)
  const [lines, setLines] = useState<Line[]>([])
  const measure = useCallback(() => {
    const root = body.current
    if (!root) return
    const box = root.getBoundingClientRect()
    const find = (key: string) => root.querySelector<HTMLElement>(`[data-key="${key}"]`)?.getBoundingClientRect()
    const from = find(`ctx:${ctx.name}`)
    const targets = [find(`cluster:${cluster.name}`), find(`user:${user.name}`)]
    // Only draw when the contexts sit in a column to the left of the clusters and users.
    if (!from || targets.some((t) => !t || t.left < from.right)) return setLines([])
    setLines(
      targets.map((t, i) => {
        const x1 = from.right - box.left
        const y1 = from.top + from.height / 2 - box.top
        const x2 = t!.left - box.left
        const y2 = t!.top + Math.min(t!.height / 2, 22) - box.top
        const mid = (x1 + x2) / 2
        return { id: `${i}:${ctx.name}:${i ? user.name : cluster.name}`, d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}` }
      }),
    )
  }, [ctx.name, cluster.name, user.name])

  useLayoutEffect(() => {
    measure()
    const observer = new ResizeObserver(measure)
    if (body.current) observer.observe(body.current)
    return () => observer.disconnect()
  }, [measure])

  const command = ['kubectl get pods', ctxFlag && `--context ${ctxFlag}`, nsFlag && `-n ${nsFlag}`].filter(Boolean).join(' ')

  return (
    <div className="dg tl">
      <div className="tl-kc-file">
        <span className="dg-caption tl-path">~/.kube/config</span>
        <code>
          current-context:{' '}
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={current} className="tl-kc-current" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}>
              {current}
            </motion.span>
          </AnimatePresence>
        </code>
      </div>

      <div className="tl-kc-body" ref={body}>
        <svg className="tl-kc-lines" aria-hidden>
          <AnimatePresence>
            {lines.map((l) => (
              <motion.path key={l.id} d={l.d} initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} />
            ))}
          </AnimatePresence>
        </svg>

        <section className="tl-kc-col">
          <div className="dg-caption">contexts</div>
          {contexts.map((c) => {
            const isCurrent = c.name === current
            const isUsed = c.name === ctx.name
            return (
              <button key={c.name} type="button" data-key={`ctx:${c.name}`} className={`tl-kc-card tl-kc-ctx${isUsed ? ' is-used' : ''}${isCurrent ? ' is-current' : ''}`} onClick={() => use(c.name)} aria-pressed={isCurrent}>
                <span className="tl-kc-name">
                  {c.name}
                  {isCurrent && <span className="tl-kc-tag">current</span>}
                  {ctxFlag === c.name && <span className="tl-kc-tag is-flag">--context</span>}
                </span>
                <span className="tl-kc-triple">
                  <span>cluster: {c.cluster}</span>
                  <span>user: {c.user}</span>
                  <span className={c.namespace ? undefined : 'tl-kc-unset'}>namespace: {c.namespace ?? '(not set)'}</span>
                </span>
              </button>
            )
          })}
        </section>

        <div className="tl-kc-right">
          <section className="tl-kc-col">
            <div className="dg-caption">clusters</div>
            {CLUSTERS.map((c) => (
              <div key={c.name} data-key={`cluster:${c.name}`} className={`tl-kc-card${c.name === cluster.name ? ' is-used' : ''}`}>
                <span className="tl-kc-name">{c.name}</span>
                <span className="tl-kc-detail">server: {c.server}</span>
              </div>
            ))}
          </section>
          <section className="tl-kc-col">
            <div className="dg-caption">users</div>
            {USERS.map((u) => (
              <div key={u.name} data-key={`user:${u.name}`} className={`tl-kc-card${u.name === user.name ? ' is-used' : ''}`}>
                <span className="tl-kc-name">{u.name}</span>
                <span className="tl-kc-detail">{u.auth}</span>
              </div>
            ))}
          </section>
        </div>
      </div>

      <div className="tl-kc-log" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={log.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
            <div>
              <span className="tl-dollar">$</span> {log.cmd}
            </div>
            <div className="tl-kc-out">{log.out}</div>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="tl-kc-controls">
        <div className="tl-kc-control">
          <span className="dg-caption">Namespace of {current}, saved in the file</span>
          <span className="tl-chips">
            {NAMESPACES.map((ns) => {
              const on = (contexts.find((c) => c.name === current)!.namespace ?? 'default') === ns
              return (
                <button key={ns} type="button" className={on ? 'is-on' : undefined} onClick={() => !on && setNamespace(ns)}>
                  {ns}
                </button>
              )
            })}
          </span>
        </div>
        <div className="tl-kc-control">
          <span className="dg-caption">--context, for one command</span>
          <span className="tl-chips">
            <button type="button" className={ctxFlag === null ? 'is-on' : undefined} onClick={() => setCtxFlag(null)}>
              off
            </button>
            {contexts.map((c) => (
              <button key={c.name} type="button" className={ctxFlag === c.name ? 'is-on' : undefined} onClick={() => setCtxFlag(c.name)}>
                {c.name}
              </button>
            ))}
          </span>
        </div>
        <div className="tl-kc-control">
          <span className="dg-caption">-n, for one command</span>
          <span className="tl-chips">
            <button type="button" className={nsFlag === null ? 'is-on' : undefined} onClick={() => setNsFlag(null)}>
              off
            </button>
            {NAMESPACES.map((ns) => (
              <button key={ns} type="button" className={nsFlag === ns ? 'is-on' : undefined} onClick={() => setNsFlag(ns)}>
                {ns}
              </button>
            ))}
          </span>
        </div>
      </div>

      <div className="tl-kc-resolve">
        <div className="tl-term tl-term--prompt tl-wrap">
          <span className="tl-dollar">$</span> {command}
        </div>
        <dl>
          <Row label="context" value={ctx.name} from={ctxFlag ? '--context flag' : 'current-context'} />
          <Row label="server" value={cluster.server} from={`cluster ${cluster.name}`} />
          <Row label="proves identity with" value={user.proves} from={`user ${user.name}`} />
          <Row label="namespace" value={namespace} from={nsFrom} />
        </dl>
        <code className="tl-kc-request">
          <span className="tl-method">GET</span> {cluster.server}/api/v1/namespaces/{namespace}/pods
        </code>
      </div>
    </div>
  )
}

function Row({ label, value, from }: { label: string; value: string; from: string }) {
  return (
    <div className="tl-kc-row">
      <dt>{label}</dt>
      <dd>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={value} className="tl-kc-value" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.25 }}>
            {value}
          </motion.span>
        </AnimatePresence>
        <span className="tl-kc-from">from {from}</span>
      </dd>
    </div>
  )
}
