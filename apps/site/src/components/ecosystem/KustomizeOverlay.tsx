import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Env = 'base' | 'dev' | 'prod'
type T = 'namespace' | 'prefix' | 'labels' | 'images' | 'patch' | 'generator'

interface Overlay {
  namespace?: string
  prefix?: string
  env?: string
  tag?: string
  replicas?: number
  logLevel: string
}

const OVERLAYS: Record<Env, Overlay> = {
  base: { logLevel: 'info' },
  dev: { namespace: 'shop-dev', prefix: 'dev-', env: 'dev', logLevel: 'debug' },
  prod: { namespace: 'shop-prod', prefix: 'prod-', env: 'prod', tag: '1.4.2', replicas: 3, logLevel: 'warn' },
}

/** The kustomization.yaml line that turns each transformer on, for the selected overlay. */
function kustomization(env: Env, o: Overlay): { id: T | 'resources'; text: string }[] {
  if (env === 'base')
    return [
      { id: 'resources', text: 'resources: [deployment.yaml, service.yaml]' },
      { id: 'generator', text: `configMapGenerator: web-config  LOG_LEVEL=${o.logLevel}` },
    ]
  const out: { id: T | 'resources'; text: string }[] = [{ id: 'resources', text: 'resources: [../../base]' }]
  if (o.namespace) out.push({ id: 'namespace', text: `namespace: ${o.namespace}` })
  if (o.prefix) out.push({ id: 'prefix', text: `namePrefix: ${o.prefix}` })
  if (o.env) out.push({ id: 'labels', text: `labels: env=${o.env}` })
  if (o.tag) out.push({ id: 'images', text: `images: web  newTag=${o.tag}` })
  if (o.replicas) out.push({ id: 'patch', text: `patches: replicas.yaml  (replicas: ${o.replicas})` })
  out.push({ id: 'generator', text: `configMapGenerator: web-config  behavior=merge  LOG_LEVEL=${o.logLevel}` })
  return out
}

/**
 * A stand-in for Kustomize's name suffix: a short hash of the ConfigMap's contents,
 * so any change to the data gives the ConfigMap a new name.
 */
function suffix(data: string) {
  const alphabet = 'bcdfghkmt2456789'
  let h = 2166136261
  for (const ch of data) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  let out = ''
  for (let i = 0; i < 10; i++) {
    h = Math.imul(h ^ (h >>> 13), 2246822519)
    out += alphabet[(h >>> 7) & 15]
  }
  return out
}

type Seg = string | { text: string; by: T }
type Line = { key: string; segs: Seg[] }

function build(o: Overlay, on: Record<T, boolean>, level: string): Line[] {
  const L = (key: string, ...segs: Seg[]): Line => ({ key, segs })
  const prefix = on.prefix && o.prefix ? o.prefix : ''
  const pre: Seg[] = prefix ? [{ text: prefix, by: 'prefix' }] : []
  const cmName: Seg[] = [...pre, { text: `web-config-${suffix(`LOG_LEVEL=${level}`)}`, by: 'generator' }]
  const meta = (kind: string, name: Seg[]): Line[] => [
    L(`${kind}-meta`, 'metadata:'),
    L(`${kind}-name`, '  name: ', ...name),
    ...(on.namespace && o.namespace ? [L(`${kind}-ns`, '  namespace: ', { text: o.namespace, by: 'namespace' })] : []),
    ...(on.labels && o.env ? [L(`${kind}-labels`, '  labels:'), L(`${kind}-env`, '    ', { text: `env: ${o.env}`, by: 'labels' })] : []),
  ]
  const replicas = on.patch && o.replicas ? o.replicas : 1
  const tag = on.images && o.tag ? o.tag : '1.4.0'
  return [
    L('cm-api', 'apiVersion: v1'),
    L('cm-kind', 'kind: ConfigMap'),
    ...meta('cm', cmName),
    L('cm-data', 'data:'),
    L('cm-level', '  LOG_LEVEL: ', { text: level, by: 'generator' }),
    L('svc-sep', '---'),
    L('svc-api', 'apiVersion: v1'),
    L('svc-kind', 'kind: Service'),
    ...meta('svc', [...pre, 'web']),
    L('svc-spec', 'spec:'),
    L('svc-sel', '  selector: { app: web }'),
    L('svc-ports', '  ports: [{ port: 80 }]'),
    L('dep-sep', '---'),
    L('dep-api', 'apiVersion: apps/v1'),
    L('dep-kind', 'kind: Deployment'),
    ...meta('dep', [...pre, 'web']),
    L('dep-spec', 'spec:'),
    L('dep-replicas', '  replicas: ', replicas === 1 ? '1' : { text: String(replicas), by: 'patch' }),
    L('dep-tpl', '  template:'),
    L('dep-tspec', '    spec:'),
    L('dep-ctrs', '      containers:'),
    L('dep-ctr', '        - name: web'),
    L('dep-image', '          image: ghcr.io/acme/web:', tag === '1.4.0' ? tag : { text: tag, by: 'images' }),
    L('dep-envfrom', '          envFrom:'),
    L('dep-ref', '            - configMapRef:'),
    L('dep-cm', '                name: ', ...cmName),
  ]
}

const LABEL: Record<T, string> = {
  namespace: 'namespace',
  prefix: 'namePrefix',
  labels: 'labels',
  images: 'images',
  patch: 'patch',
  generator: 'generator',
}

const ALL_ON: Record<T, boolean> = { namespace: true, prefix: true, labels: true, images: true, patch: true, generator: true }

/**
 * One base and two overlays. Pick an overlay, switch its transformers on and off, change the config
 * and watch the generated ConfigMap's name follow its contents. Lessons use it as <KustomizeOverlay />.
 */
export function KustomizeOverlay() {
  const [env, setEnv] = useState<Env>('prod')
  const [on, setOn] = useState(ALL_ON)
  const [levels, setLevels] = useState<Record<Env, string>>({ base: 'info', dev: 'debug', prod: 'warn' })
  const o = { ...OVERLAYS[env], logLevel: levels[env] }
  // With the generator line off, the overlay doesn't merge, so the base's value comes through.
  const level = env !== 'base' && !on.generator ? levels.base : levels[env]
  const lines = build(o, on, level)
  const k = kustomization(env, o)
  const dir = env === 'base' ? 'base' : `overlays/${env}`

  return (
    <div className="dg eco eco-kust">
      <div className="eco-bar">
        <div className="dg-segment" role="group" aria-label="Directory to build">
          {(['base', 'dev', 'prod'] as const).map((e) => (
            <button key={e} type="button" className={env === e ? 'is-on' : undefined} onClick={() => setEnv(e)}>
              {e === 'base' ? 'base/' : `overlays/${e}/`}
            </button>
          ))}
        </div>
        <div className="dg-segment" role="group" aria-label="LOG_LEVEL">
          {['debug', 'info', 'warn'].map((l) => (
            <button
              key={l}
              type="button"
              className={levels[env] === l ? 'is-on' : undefined}
              onClick={() => setLevels({ ...levels, [env]: l })}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <div className="eco-kust-grid">
        <div className="eco-panel eco-kust-file">
          <div className="eco-caption">
            {dir}/kustomization.yaml <span>tap a line to comment it out</span>
          </div>
          <ul className="eco-kust-lines">
            {k.map((line) => {
              const id = line.id
              const active = id === 'resources' || env === 'base' || on[id]
              return (
                <li key={`${env}-${id}`}>
                  <button
                    type="button"
                    className={`eco-kline by-${id}${active ? ' is-on' : ''}`}
                    disabled={id === 'resources' || env === 'base'}
                    aria-pressed={active}
                    onClick={() => id !== 'resources' && setOn({ ...on, [id]: !on[id] })}
                  >
                    <span className="eco-kline-mark">{active ? '' : '# '}</span>
                    {line.text}
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="eco-kust-note">
            {env === 'base'
              ? 'The base lists the plain manifests. It knows nothing about the overlays built on it.'
              : `The overlay points at the base and layers changes on top. base/ stays exactly as it is.`}
          </div>
        </div>

        <div className="eco-kust-out">
          <div className="eco-caption">
            kubectl kustomize {dir} <span>output</span>
          </div>
          <div className="eco-code">
            <AnimatePresence initial={false}>
              {lines.map((line) => (
                <motion.div
                  key={line.key}
                  className="eco-line"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25 }}
                >
                  {line.segs.map((s, j) =>
                    typeof s === 'string' ? (
                      <span key={j}>{s}</span>
                    ) : (
                      <motion.span
                        key={`${j}-${s.text}`}
                        className={`eco-val by-${s.by}`}
                        title={`set by ${LABEL[s.by]}`}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                      >
                        {s.text}
                      </motion.span>
                    ),
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  )
}
