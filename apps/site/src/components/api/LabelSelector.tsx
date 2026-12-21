import { motion } from 'motion/react'
import { useState } from 'react'

type Labels = Record<string, string>
type Op = '=' | '!=' | 'in' | 'notin' | 'exists' | '!exists'
interface Req {
  key: string
  op: Op
  values: string[]
}

const pods: { name: string; labels: Labels }[] = [
  { name: 'web-5d8f', labels: { app: 'web', env: 'prod', tier: 'frontend' } },
  { name: 'web-q2lx', labels: { app: 'web', env: 'staging', tier: 'frontend' } },
  { name: 'api-7cwn', labels: { app: 'api', env: 'prod', tier: 'backend' } },
  { name: 'api-m4zt', labels: { app: 'api', env: 'qa', tier: 'backend' } },
  { name: 'redis-0', labels: { app: 'redis', env: 'prod', tier: 'cache' } },
  { name: 'report-x8', labels: { app: 'report', env: 'dev' } },
  { name: 'web-h1vr', labels: { app: 'web', env: 'dev', tier: 'frontend' } },
  { name: 'toolbox', labels: { app: 'toolbox' } },
]

const presets = ['app=web', 'env=prod,tier!=frontend', 'env in (prod,qa)', 'tier notin (frontend,backend)', '!tier', 'app=web,app=api']

const KEY = '[A-Za-z0-9](?:[-A-Za-z0-9_./]*[A-Za-z0-9])?'
const VAL = '[-A-Za-z0-9_.]*'

function parse(text: string): Req[] | string {
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  parts.push(cur)
  const reqs: Req[] = []
  for (const raw of parts) {
    const p = raw.trim()
    if (!p) return parts.length === 1 ? [] : 'An empty requirement between commas'
    let m = new RegExp(`^!\\s*(${KEY})$`).exec(p)
    if (m) {
      reqs.push({ key: m[1], op: '!exists', values: [] })
      continue
    }
    m = new RegExp(`^(${KEY})\\s*(==|=|!=)\\s*(${VAL})$`).exec(p)
    if (m) {
      reqs.push({ key: m[1], op: m[2] === '!=' ? '!=' : '=', values: [m[3]] })
      continue
    }
    m = new RegExp(`^(${KEY})\\s+(in|notin)\\s*\\(([^)]*)\\)$`).exec(p)
    if (m) {
      const values = m[3].split(',').map((v) => v.trim())
      if (values.some((v) => !new RegExp(`^${VAL}$`).test(v)) || values.every((v) => !v)) return `Bad value list in "${p}"`
      reqs.push({ key: m[1], op: m[2] as Op, values: values.filter(Boolean) })
      continue
    }
    m = new RegExp(`^(${KEY})$`).exec(p)
    if (m) {
      reqs.push({ key: m[1], op: 'exists', values: [] })
      continue
    }
    return `Can't read "${p}"`
  }
  return reqs
}

function test(r: Req, labels: Labels) {
  const has = r.key in labels
  const v = labels[r.key]
  switch (r.op) {
    case '=':
      return has && v === r.values[0]
    case '!=':
      return !has || v !== r.values[0]
    case 'in':
      return has && r.values.includes(v)
    case 'notin':
      return !has || !r.values.includes(v)
    case 'exists':
      return has
    case '!exists':
      return !has
  }
}

function toYaml(reqs: Req[]) {
  const eq = reqs.filter((r) => r.op === '=')
  const rest = reqs.filter((r) => r.op !== '=')
  const out = ['selector:']
  if (eq.length) {
    out.push('  matchLabels:')
    // matchLabels is a map: a second requirement on the same key replaces the first.
    const map = new Map(eq.map((r) => [r.key, r.values[0]]))
    map.forEach((v, k) => out.push(`    ${k}: ${v || '""'}`))
    if (map.size < eq.length) out.push('    # one key, one value: a map cannot say app=web AND app=api')
  }
  if (rest.length) {
    out.push('  matchExpressions:')
    for (const r of rest) {
      const op = { '!=': 'NotIn', in: 'In', notin: 'NotIn', exists: 'Exists', '!exists': 'DoesNotExist', '=': 'In' }[r.op]
      const values = r.values.length ? `, values: [${r.values.join(', ')}]` : ''
      out.push(`    - { key: ${r.key}, operator: ${op}${values} }`)
    }
  }
  if (!reqs.length) out.push('  {}   # matches everything')
  return out.join('\n')
}

/**
 * Eight labelled pods and a label selector. Type a selector or pick one, and see which pods match,
 * which requirement rules each one out, and the same selector as matchLabels/matchExpressions. Lessons use it as <LabelSelector />.
 */
export function LabelSelector() {
  const [text, setText] = useState(presets[1])
  const parsed = parse(text)
  const error = typeof parsed === 'string' ? parsed : null
  const reqs = typeof parsed === 'string' ? [] : parsed
  const results = pods.map((p) => {
    const failed = reqs.filter((r) => !test(r, p.labels)).map((r) => r.key)
    return { ...p, match: !error && failed.length === 0, failed, checked: reqs.map((r) => r.key) }
  })
  const count = results.filter((r) => r.match).length

  return (
    <div className="dg ax ls">
      <label className="ls-input">
        <span>-l</span>
        <input value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Label selector" />
      </label>
      <div className="ls-presets" aria-label="Example selectors">
        {presets.map((p) => (
          <button key={p} type="button" className={p === text ? 'is-on' : undefined} onClick={() => setText(p)}>
            {p}
          </button>
        ))}
      </div>

      <div className="ls-summary" aria-live="polite">
        {error ? <span className="is-bad">{error}</span> : <span>{count === 0 ? 'No pods match' : `${count} of ${pods.length} pods match`}</span>}
      </div>

      <div className="ls-pods">
        {results.map((p) => (
          <motion.div key={p.name} className={`ls-pod${p.match ? ' is-match' : ''}`} animate={{ opacity: p.match ? 1 : 0.55, scale: p.match ? 1 : 0.97 }} transition={{ duration: 0.3 }}>
            <div className="ls-name">
              <i />
              {p.name}
            </div>
            <div className="ls-labels">
              {Object.entries(p.labels).map(([k, v]) => (
                <span key={k} className={p.failed.includes(k) ? 'is-fail' : p.checked.includes(k) ? 'is-pass' : undefined}>
                  {k}={v}
                </span>
              ))}
              {p.failed
                .filter((k) => !(k in p.labels))
                .map((k) => (
                  <span key={k} className="is-fail is-missing">
                    no {k}
                  </span>
                ))}
            </div>
          </motion.div>
        ))}
      </div>

      <div className="ls-out">
        <pre className="ax-panel">
          <code>{error ? '# fix the selector first' : toYaml(reqs)}</code>
        </pre>
      </div>
    </div>
  )
}
