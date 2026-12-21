import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { edgePath, useAnchors } from './serviceAnchors'

type Namespace = 'shop' | 'default'
type By = 'kubernetes' | 'forward'

interface Attempt {
  name: string
  /** Which search domain was appended, if any. */
  suffix: string | null
  by: By
  answer: string[] | null
}

interface Leg {
  to: 'coredns' | 'upstream' | 'pod'
  attempt: number
}

const ZONE = 'cluster.local'
const NDOTS = 5

const CLUSTER: Record<string, string[]> = {
  'web.shop.svc.cluster.local': ['A 10.96.0.42'],
  '_http._tcp.web.shop.svc.cluster.local': ['SRV 10 100 80 web.shop.svc.cluster.local.'],
  'db.data.svc.cluster.local': ['A 10.244.1.21', 'A 10.244.2.22'],
  'db-0.db.data.svc.cluster.local': ['A 10.244.1.21'],
  'kubernetes.default.svc.cluster.local': ['A 10.96.0.1'],
}
const INTERNET: Record<string, string[]> = {
  'api.example.com': ['A 203.0.113.7'],
}

const QUERIES = ['web', 'web.shop', 'db.data', 'db-0.db.data', '_http._tcp.web.shop', 'kubernetes.default', 'api.example.com', 'api.example.com.']

/** Lets a long DNS name wrap after its dots instead of in the middle of a label. */
const dotted = (name: string) => name.split('.').map((part, i, all) => (i < all.length - 1 ? <span key={i}>{part}.<wbr /></span> : <span key={i}>{part}</span>))

const search = (ns: Namespace) => [`${ns}.svc.${ZONE}`, `svc.${ZONE}`, ZONE]

/** The names a glibc-style resolver tries, in order, with this pod's search list and ndots. */
function candidates(query: string, ns: Namespace): { name: string; suffix: string | null }[] {
  if (query.endsWith('.')) return [{ name: query.slice(0, -1), suffix: null }]
  const expanded = search(ns).map((d) => ({ name: `${query}.${d}`, suffix: d }))
  const dots = query.split('.').length - 1
  return dots >= NDOTS ? [{ name: query, suffix: null }, ...expanded] : [...expanded, { name: query, suffix: null }]
}

function resolve(query: string, ns: Namespace): Attempt[] {
  const attempts: Attempt[] = []
  for (const c of candidates(query, ns)) {
    const inCluster = c.name === ZONE || c.name.endsWith(`.${ZONE}`)
    const answer = (inCluster ? CLUSTER : INTERNET)[c.name] ?? null
    attempts.push({ ...c, by: inCluster ? 'kubernetes' : 'forward', answer })
    if (answer) break
  }
  return attempts
}

function legsFor(attempts: Attempt[]): Leg[] {
  return attempts.flatMap((a, i): Leg[] =>
    a.by === 'forward'
      ? [
          { to: 'coredns', attempt: i },
          { to: 'upstream', attempt: i },
          { to: 'coredns', attempt: i },
          { to: 'pod', attempt: i },
        ]
      : [
          { to: 'coredns', attempt: i },
          { to: 'pod', attempt: i },
        ],
  )
}

/**
 * A DNS lookup from a pod, one query at a time: the search list from resolv.conf, ndots, CoreDNS answering cluster
 * names itself and forwarding the rest. Lessons use it as <DnsLookup />.
 */
export function DnsLookup() {
  const [ns, setNs] = useState<Namespace>('shop')
  const [query, setQuery] = useState('web')
  const [run, setRun] = useState(0)
  const [leg, setLeg] = useState(0)
  const timer = useRef(0)
  const attempts = resolve(query, ns)
  const legs = legsFor(attempts)
  const { stage, anchor, anchors } = useAnchors(`${ns}${query}`)

  useEffect(() => () => clearTimeout(timer.current), [])

  const start = (nextQuery = query, nextNs = ns) => {
    clearTimeout(timer.current)
    setQuery(nextQuery)
    setNs(nextNs)
    setLeg(0)
    setRun((r) => r + 1)
  }

  const current = legs[Math.min(leg, legs.length - 1)]
  const finished = leg >= legs.length
  const active = finished ? -1 : current.attempt
  // An attempt's result shows once its answer has flown back to the pod.
  const answered = (i: number) => legs.findIndex((l) => l.attempt === i && l.to === 'pod') < leg
  const shown = attempts.filter((_, i) => i <= (finished ? attempts.length - 1 : current.attempt))
  const final = attempts[attempts.length - 1]
  const plugin: By | null = finished ? null : attempts[current.attempt].by
  const returning = current.to === 'pod' || (current.to === 'coredns' && legs[leg - 1]?.to === 'upstream')
  const packetTone = returning ? (attempts[current.attempt].answer ? 'is-good' : 'is-bad') : ''

  const pod = anchors.pod
  const target = anchors[current.to]
  const from = leg === 0 ? pod : anchors[legs[leg - 1].to]

  return (
    <div className="dg sv">
      <div className="dg-controls">
        <label className="dg-field">
          <span>pod namespace</span>
          <span className="dg-segment" role="radiogroup" aria-label="Namespace of the client pod">
            {(['shop', 'default'] as const).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={n === ns} className={n === ns ? 'is-on' : undefined} onClick={() => start(query, n)}>
                {n}
              </button>
            ))}
          </span>
        </label>
      </div>
      <div className="dn-queries" role="radiogroup" aria-label="Name to look up">
        {QUERIES.map((q) => (
          <button key={q} type="button" role="radio" aria-checked={q === query} className={q === query ? 'is-on' : undefined} onClick={() => start(q)}>
            {q}
          </button>
        ))}
      </div>

      <div className="sv-stage" ref={stage}>
        <svg className="sv-wires" aria-hidden>
          <path d={edgePath(anchors.pod, anchors.coredns)} className={`sv-wire ${plugin ? 'is-on' : 'is-off'}`} />
          <path d={edgePath(anchors.coredns, anchors.upstream)} className={`sv-wire ${plugin === 'forward' ? 'is-on' : 'is-off'}`} />
        </svg>
        <div className="dn-flow">
          <div className="sv-card dn-pod" ref={anchor('pod')}>
            <div className="sv-kicker">pod in {ns}</div>
            <div className="dn-file">/etc/resolv.conf</div>
            <pre className="dn-conf">
              <span>nameserver 10.96.0.10</span>
              <span>
                search{' '}
                {search(ns).map((d) => (
                  <span key={d} className={`dn-domain${attempts[active]?.suffix === d ? ' is-on' : ''}`}>
                    {d}
                  </span>
                ))}
              </span>
              <span>options ndots:{NDOTS}</span>
            </pre>
          </div>
          <div className={`sv-card sv-service dn-coredns${plugin ? ' is-busy' : ''}`} ref={anchor('coredns')}>
            <div className="sv-kicker">CoreDNS</div>
            <div className="dn-sub">Service kube-dns · 10.96.0.10</div>
            <div className={`dn-plugin${plugin === 'kubernetes' ? ' is-on' : ''}`}>kubernetes {ZONE}</div>
            <div className={`dn-plugin${plugin === 'forward' ? ' is-on' : ''}`}>forward . /etc/resolv.conf</div>
          </div>
          <div className={`sv-card dn-upstream${plugin === 'forward' ? ' is-lit' : ''}`} ref={anchor('upstream')}>
            <div className="sv-kicker">upstream DNS</div>
            <div className="dn-sub">the node’s resolver, for every name outside {ZONE}</div>
          </div>
        </div>

        {!finished && pod && from && target && (
          <motion.span
            key={`${run}-${leg}`}
            className={`sv-packet ${packetTone}`}
            initial={{ x: from.x, y: from.y }}
            animate={{ x: target.x, y: target.y }}
            transition={{ duration: 0.55, ease: [0.45, 0, 0.2, 1] }}
            onAnimationComplete={() => {
              timer.current = window.setTimeout(() => setLeg((l) => l + 1), current.to === 'pod' ? 380 : 140)
            }}
          />
        )}
      </div>

      <ol className="dn-attempts" aria-live="polite">
        <AnimatePresence initial={false}>
          {shown.map((a, i) => {
            const done = answered(i)
            return (
              <motion.li key={`${run}-${i}`} className={i === active ? 'is-active' : undefined} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
                <span className="dn-n">{i + 1}</span>
                <code className="dn-name">
                  {a.suffix ? (
                    <>
                      {dotted(a.name.slice(0, -a.suffix.length))}
                      <span className="dn-suffix">{dotted(a.suffix)}</span>
                    </>
                  ) : (
                    dotted(a.name)
                  )}
                </code>
                <span className="dn-result">
                  {done ? (
                    a.answer ? (
                      a.answer.map((r) => (
                        <span key={r} className="sv-chip is-good">
                          {r}
                        </span>
                      ))
                    ) : (
                      <span className="sv-chip is-bad">NXDOMAIN</span>
                    )
                  ) : (
                    <span className="dn-wait">asking…</span>
                  )}
                  <small>{a.by === 'kubernetes' ? 'CoreDNS checked the cluster’s records' : 'forwarded upstream'}</small>
                </span>
              </motion.li>
            )
          })}
        </AnimatePresence>
      </ol>

      <p className="dg-note">
        {finished
          ? final.answer
            ? `Resolved ${query} in ${attempts.length} ${attempts.length === 1 ? 'query' : 'queries'}.`
            : `${query} does not exist anywhere the resolver looked: ${attempts.length} queries, all NXDOMAIN.`
          : query.endsWith('.')
            ? 'A trailing dot marks the name as complete, so the search list is skipped.'
            : query.split('.').length - 1 >= NDOTS
              ? `${query} has at least ${NDOTS} dots, so it is tried as written first.`
              : `${query} has fewer than ${NDOTS} dots, so the resolver tries each search domain before the name as written.`}
      </p>

      <div className="dg-actions">
        <button type="button" onClick={() => start()}>
          Replay lookup
        </button>
      </div>
    </div>
  )
}
