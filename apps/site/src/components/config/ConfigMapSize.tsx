import { motion } from 'motion/react'
import { useState } from 'react'

const MIB = 1048576
const ANNOTATIONS = 262144

interface Item {
  key: string
  bytes: number
  what: string
}

const items: Item[] = [
  { key: 'LOG_LEVEL', bytes: 5, what: 'one setting' },
  { key: 'app.properties', bytes: 2_300, what: 'a properties file' },
  { key: 'nginx.conf', bytes: 6_100, what: 'a web server config' },
  { key: 'flags.json', bytes: 48_000, what: 'feature flags' },
  { key: 'ca-bundle.crt', bytes: 220_000, what: 'a public CA bundle' },
  { key: 'dashboard.json', bytes: 410_000, what: 'a Grafana dashboard' },
  { key: 'GeoLite2-City.mmdb', bytes: 61_000_000, what: 'a GeoIP database' },
]

type Mode = 'apply' | 'server-side' | 'create'

const fmt = (n: number) => (n >= MIB ? `${(n / MIB).toFixed(1)} MiB` : n >= 1024 ? `${Math.round(n / 1024)} KiB` : `${n} B`)

/**
 * Add files to one ConfigMap and watch the total climb toward the 1 MiB limit the API server enforces,
 * and the lower 256 KiB wall that client-side kubectl apply hits first. Lessons use it as <ConfigMapSize />.
 */
export function ConfigMapSize() {
  const [on, setOn] = useState<string[]>(['LOG_LEVEL', 'app.properties', 'nginx.conf'])
  const [mode, setMode] = useState<Mode>('apply')
  const total = items.filter((i) => on.includes(i.key)).reduce((n, i) => n + i.bytes, 0)
  const scale = (n: number) => Math.min(100, (n / (MIB * 1.25)) * 100)
  const tooBig = total > MIB
  const annotationTooBig = mode === 'apply' && total > ANNOTATIONS
  const errors = [annotationTooBig && `metadata.annotations: Too long: may not be more than ${ANNOTATIONS} bytes`, tooBig && `[]: Too long: may not be more than ${MIB} bytes`].filter(Boolean)
  const verdict = errors.length
    ? { tone: 'bad', text: `The ConfigMap "app-config" is invalid: ${errors.length > 1 ? `[${errors.join(', ')}]` : errors[0]}` }
    : { tone: 'good', text: `configmap/app-config ${mode === 'create' ? 'created' : 'configured'}` }

  const command = { apply: 'kubectl apply -f app-config.yaml', 'server-side': 'kubectl apply --server-side -f app-config.yaml', create: 'kubectl create -f app-config.yaml' }[mode]

  return (
    <div className="dg cs cs-size">
      <div className="cs-files">
        {items.map((i) => {
          const active = on.includes(i.key)
          return (
            <button key={i.key} type="button" className={`cs-file${active ? ' is-on' : ''}${i.bytes > MIB ? ' is-huge' : ''}`} aria-pressed={active} onClick={() => setOn((o) => (active ? o.filter((k) => k !== i.key) : [...o, i.key]))}>
              <b>{i.key}</b>
              <small>
                {fmt(i.bytes)} · {i.what}
              </small>
            </button>
          )
        })}
      </div>

      <div className="cs-gauge" role="img" aria-label={`${fmt(total)} of 1 MiB`}>
        <motion.div className={`cs-fill${tooBig ? ' is-bad' : annotationTooBig ? ' is-warn' : ''}`} animate={{ width: `${scale(total)}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
        {total > MIB * 1.25 && <span className="cs-overflow">×{Math.round(total / MIB)}</span>}
        <span className={`cs-mark is-ann${mode === 'apply' ? '' : ' is-off'}`} style={{ left: `${scale(ANNOTATIONS)}%` }}>
          <small>256 KiB · annotations</small>
        </span>
        <span className="cs-mark is-limit" style={{ left: `${scale(MIB)}%` }}>
          <small>1 MiB · limit</small>
        </span>
      </div>
      <div className="cs-total">
        <b>{fmt(total)}</b> of values. Keys don’t count toward the limit.
      </div>

      <div className="dg-segment" role="radiogroup" aria-label="How you send it">
        {(['apply', 'server-side', 'create'] as Mode[]).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'is-on' : undefined} onClick={() => setMode(m)}>
            {m === 'apply' ? 'apply' : m === 'server-side' ? 'apply --server-side' : 'create'}
          </button>
        ))}
      </div>

      <pre className="cs-panel cs-term">
        <code>
          <span className="cs-dim">$</span> {command}
          {'\n'}
          <motion.span key={verdict.text} className={verdict.tone === 'bad' ? 'cs-bad' : 'cs-good'} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {verdict.text}
          </motion.span>
        </code>
      </pre>
      <p className="dg-note">
        {tooBig
          ? 'Over 1 MiB, no client can save it. Ship big files in the image, a volume, or download them in an init container.'
          : annotationTooBig
            ? 'Client-side apply copies the whole object into the last-applied-configuration annotation, and all annotations together must fit in 256 KiB. Server-side apply or create avoid that copy.'
            : mode === 'apply'
              ? 'Client-side apply also stores a copy of the object in an annotation. Fine while it stays small.'
              : 'No annotation copy, so only the 1 MiB limit applies.'}
      </p>
    </div>
  )
}
