import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type PathType = 'Prefix' | 'Exact'
interface Rule {
  id: string
  host: string | null
  path: string
  type: PathType
  backend: string
}

const RULES: Rule[] = [
  { id: 'a', host: 'shop.example.com', path: '/', type: 'Prefix', backend: 'storefront' },
  { id: 'b', host: 'shop.example.com', path: '/api', type: 'Prefix', backend: 'api' },
  { id: 'c', host: 'shop.example.com', path: '/api/v1/legacy', type: 'Prefix', backend: 'legacy' },
  { id: 'd', host: 'shop.example.com', path: '/checkout', type: 'Exact', backend: 'checkout' },
  { id: 'e', host: '*.example.com', path: '/', type: 'Prefix', backend: 'landing' },
]
const DEFAULT_BACKEND = 'not-found'
const BACKENDS = ['storefront', 'api', 'legacy', 'checkout', 'landing', DEFAULT_BACKEND]

const HOSTS = ['shop.example.com', 'blog.example.com', 'eu.shop.example.com', 'example.com']
const PATHS = ['/', '/api/orders', '/apiv2', '/api/v1/legacy/', '/checkout', '/checkout/', '/Checkout']

const elements = (p: string) => p.split('/').filter(Boolean)

function hostMatches(rule: string | null, host: string) {
  if (rule === null) return true
  if (rule.startsWith('*.')) {
    const suffix = rule.slice(1)
    return host.endsWith(suffix) && !host.slice(0, -suffix.length).includes('.') && host.length > suffix.length
  }
  return rule === host
}

function pathVerdict(rule: Rule, path: string): { ok: boolean; why: string } {
  if (rule.type === 'Exact') {
    if (rule.path === path) return { ok: true, why: 'the path is exactly the same' }
    if (rule.path.toLowerCase() === path.toLowerCase()) return { ok: false, why: 'Exact is case sensitive' }
    return { ok: false, why: `Exact needs ${rule.path} and nothing else` }
  }
  const want = elements(rule.path)
  const got = elements(path)
  if (want.length > got.length) return { ok: false, why: `the request has fewer path elements than ${rule.path}` }
  for (let i = 0; i < want.length; i++) {
    if (want[i] !== got[i]) {
      if (got[i].startsWith(want[i])) return { ok: false, why: `"${got[i]}" is not the element "${want[i]}": Prefix compares whole elements` }
      if (got[i].toLowerCase() === want[i].toLowerCase()) return { ok: false, why: 'Prefix is case sensitive' }
      return { ok: false, why: `"${got[i]}" is not "${want[i]}"` }
    }
  }
  return { ok: true, why: want.length ? `starts with the element${want.length > 1 ? 's' : ''} ${rule.path}` : '/ matches every path' }
}

function route(host: string, path: string) {
  const exact = RULES.some((r) => r.host === host)
  const hostRules = (r: Rule) => (exact ? r.host === host : hostMatches(r.host, host))
  const rows = RULES.map((r) => {
    if (!hostRules(r)) {
      const why = r.host?.startsWith('*.') && hostMatches(r.host, host) ? 'the rules for the exact host are used instead' : r.host?.startsWith('*.') ? 'a wildcard covers exactly one DNS label' : 'a different host'
      return { rule: r, state: 'host' as const, why }
    }
    const v = pathVerdict(r, path)
    return { rule: r, state: v.ok ? ('match' as const) : ('miss' as const), why: v.why }
  })
  const matches = rows.filter((r) => r.state === 'match')
  // Longest path wins; on a tie, Exact beats Prefix.
  matches.sort((a, b) => b.rule.path.length - a.rule.path.length || (a.rule.type === 'Exact' ? -1 : 1))
  const winner = matches[0]?.rule
  return { rows, winner, backend: winner?.backend ?? DEFAULT_BACKEND }
}

/**
 * An Ingress with host and path rules, and a request you can change. Shows which rule wins, why each other rule
 * doesn't, and which Service gets the request. Lessons use it as <IngressRouter />.
 */
export function IngressRouter() {
  const [host, setHost] = useState(HOSTS[0])
  const [path, setPath] = useState('/api/orders')
  const clean = path.startsWith('/') ? path : `/${path}`
  const { rows, winner, backend } = route(host, clean)
  const key = `${host}${clean}`

  return (
    <div className="dg tr ir">
      <div className="ir-request">
        <span className="tr-method">GET</span>
        <select value={host} onChange={(e) => setHost(e.target.value)} aria-label="Host header">
          {HOSTS.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
        <input value={path} onChange={(e) => setPath(e.target.value.replace(/\s/g, ''))} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Request path" />
      </div>
      <div className="tr-chips" aria-label="Example paths">
        {PATHS.map((p) => (
          <button key={p} type="button" className={p === clean ? 'is-on' : undefined} onClick={() => setPath(p)}>
            {p}
          </button>
        ))}
      </div>

      <div className="ir-rules" role="list" aria-label="Ingress rules">
        <div className="ir-head" aria-hidden>
          <span>host</span>
          <span>path · pathType</span>
          <span>backend</span>
        </div>
        {rows.map(({ rule, state, why }) => {
          const won = rule === winner
          return (
            <motion.div key={rule.id} role="listitem" layout className={`ir-rule is-${won ? 'win' : state}`}>
              <code className="ir-host">{rule.host}</code>
              <code className="ir-path">
                {rule.path} <small>{rule.type}</small>
              </code>
              <code className="ir-backend">{rule.backend}:80</code>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={key + state} className="ir-why" initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                  {won ? `wins: ${why}${rows.filter((r) => r.state === 'match').length > 1 ? ', and it is the longest match' : ''}` : state === 'match' ? `matches too (${why}), but a longer path wins` : `no: ${why}`}
                </motion.span>
              </AnimatePresence>
            </motion.div>
          )
        })}
        <div className={`ir-rule ir-default${winner ? '' : ' is-win'}`} role="listitem">
          <code className="ir-host">defaultBackend</code>
          <code className="ir-path">anything left</code>
          <code className="ir-backend">{DEFAULT_BACKEND}:80</code>
          <span className="ir-why">{winner ? 'used only when no rule matches' : 'no rule matched, so the default backend answers'}</span>
        </div>
      </div>

      <div className="ir-backends" aria-live="polite">
        {BACKENDS.map((b) => (
          <div key={b} className={`ir-svc${b === backend ? ' is-on' : ''}`}>
            {b === backend && <motion.span layoutId="ir-beam" className="ir-beam" transition={{ type: 'spring', stiffness: 380, damping: 32 }} />}
            <span className="tr-kicker">Service</span>
            <code>{b}</code>
          </div>
        ))}
      </div>
    </div>
  )
}
