import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Layer = 'chart' | 'file' | 'set'

interface Values {
  replicaCount: [number, Layer]
  tag: [string, Layer]
  ingress: [boolean, Layer]
  host: [string, Layer]
  memory: [string, Layer]
}

const APP_VERSION = '1.4.0'

/** Merges the three layers the way Helm does: chart defaults, then -f files, then --set, later wins. */
function merge(file: boolean, set: boolean): Values {
  const v: Values = {
    replicaCount: [1, 'chart'],
    tag: ['', 'chart'],
    ingress: [false, 'chart'],
    host: ['web.local', 'chart'],
    memory: ['256Mi', 'chart'],
  }
  if (file) {
    v.replicaCount = [3, 'file']
    v.ingress = [true, 'file']
    v.host = ['shop.example.com', 'file']
    v.memory = ['512Mi', 'file']
  }
  if (set) v.tag = ['1.4.2', 'set']
  return v
}

type Seg = string | { expr: string; value: string; src: Layer | 'release' | 'chartmeta' }
type Line = { segs: Seg[]; block?: 'ingress'; control?: boolean }

function template(v: Values, release: string): Line[] {
  const tagValue = v.tag[0] || APP_VERSION
  const tagSrc = v.tag[0] ? v.tag[1] : 'chartmeta'
  return [
    { segs: ['apiVersion: apps/v1'] },
    { segs: ['kind: Deployment'] },
    { segs: ['metadata:'] },
    { segs: ['  name: ', { expr: '{{ .Release.Name }}', value: release, src: 'release' }] },
    { segs: ['spec:'] },
    { segs: ['  replicas: ', { expr: '{{ .Values.replicaCount }}', value: String(v.replicaCount[0]), src: v.replicaCount[1] }] },
    { segs: ['  template:'] },
    { segs: ['    spec:'] },
    { segs: ['      containers:'] },
    {
      segs: [
        '        - image: ghcr.io/acme/web:',
        { expr: '{{ .Values.image.tag | default .Chart.AppVersion }}', value: tagValue, src: tagSrc },
      ],
    },
    { segs: ['          resources:'] },
    { segs: ['            limits:'] },
    { segs: ['              memory: ', { expr: '{{ .Values.resources.memory }}', value: v.memory[0], src: v.memory[1] }] },
    { segs: [{ expr: '{{- if .Values.ingress.enabled }}', value: '', src: v.ingress[1] }], control: true },
    { segs: ['---'], block: 'ingress' },
    { segs: ['apiVersion: networking.k8s.io/v1'], block: 'ingress' },
    { segs: ['kind: Ingress'], block: 'ingress' },
    { segs: ['metadata:'], block: 'ingress' },
    { segs: ['  name: ', { expr: '{{ .Release.Name }}', value: release, src: 'release' }], block: 'ingress' },
    { segs: ['spec:'], block: 'ingress' },
    { segs: ['  rules:'], block: 'ingress' },
    { segs: ['    - host: ', { expr: '{{ .Values.ingress.host }}', value: v.host[0], src: v.host[1] }], block: 'ingress' },
    { segs: [{ expr: '{{- end }}', value: '', src: v.ingress[1] }], control: true },
  ]
}

const LAYERS: { id: Layer; label: string; flag: string; lines: string[] }[] = [
  {
    id: 'chart',
    label: 'chart defaults',
    flag: 'values.yaml',
    lines: ['replicaCount: 1', 'image:', '  tag: ""', 'resources:', '  memory: 256Mi', 'ingress:', '  enabled: false', '  host: web.local'],
  },
  {
    id: 'file',
    label: 'your values file',
    flag: '-f prod.yaml',
    lines: ['replicaCount: 3', 'resources:', '  memory: 512Mi', 'ingress:', '  enabled: true', '  host: shop.example.com'],
  },
  { id: 'set', label: 'command line', flag: '--set image.tag=1.4.2', lines: ['image:', '  tag: "1.4.2"'] },
]

const SRC_LABEL: Record<string, string> = {
  chart: 'values.yaml',
  file: 'prod.yaml',
  set: '--set',
  release: 'release name',
  chartmeta: 'Chart.yaml appVersion',
}

/**
 * A Helm chart's values layers merging into one set of values, and a template rendering into a manifest.
 * Lessons use it as <HelmRender />.
 */
export function HelmRender() {
  const [file, setFile] = useState(true)
  const [set, setSet] = useState(false)
  const [release, setRelease] = useState<'web' | 'shop'>('web')
  const [view, setView] = useState<'rendered' | 'template'>('rendered')
  const v = merge(file, set)
  const lines = template(v, release)
  const on: Record<Layer, boolean> = { chart: true, file, set }
  const toggle = (id: Layer) => (id === 'file' ? setFile(!file) : id === 'set' ? setSet(!set) : undefined)

  return (
    <div className="dg eco eco-helm">
      <div className="eco-layers" role="group" aria-label="Values layers, lowest precedence first">
        {LAYERS.map((l, i) => (
          <button
            key={l.id}
            type="button"
            className={`eco-layer src-${l.id}${on[l.id] ? ' is-on' : ''}`}
            aria-pressed={on[l.id]}
            disabled={l.id === 'chart'}
            onClick={() => toggle(l.id)}
          >
            <span className="eco-layer-head">
              <span className="eco-layer-rank">{i + 1}</span>
              <span className="eco-layer-flag">{l.flag}</span>
              <span className="eco-layer-state">{l.id === 'chart' ? 'always' : on[l.id] ? 'on' : 'off'}</span>
            </span>
            <span className="eco-layer-label">{l.label}</span>
            <pre className="eco-layer-body">{l.lines.join('\n')}</pre>
          </button>
        ))}
      </div>

      <div className="eco-bar">
        <div className="dg-segment" role="group" aria-label="Release name">
          {(['web', 'shop'] as const).map((r) => (
            <button key={r} type="button" className={release === r ? 'is-on' : undefined} onClick={() => setRelease(r)}>
              helm install {r}
            </button>
          ))}
        </div>
        <div className="dg-tabs" role="group" aria-label="View">
          <button type="button" className={view === 'template' ? 'is-on' : undefined} onClick={() => setView('template')}>
            templates/
          </button>
          <button type="button" className={view === 'rendered' ? 'is-on' : undefined} onClick={() => setView('rendered')}>
            rendered
          </button>
        </div>
      </div>

      <div className="eco-code eco-render" aria-live="polite">
        <AnimatePresence initial={false}>
          {lines.map((line, i) => {
            if (view === 'rendered' && line.control) return null
            if (view === 'rendered' && line.block === 'ingress' && !v.ingress[0]) return null
            const dim = view === 'template' && line.block === 'ingress' && !v.ingress[0]
            return (
              <motion.div
                key={`${i}-${line.block ?? ''}`}
                layout="position"
                className={`eco-line${dim ? ' is-dim' : ''}${line.control ? ' is-control' : ''}`}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: dim ? 0.38 : 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.28 }}
              >
                {line.segs.map((s, j) =>
                  typeof s === 'string' ? (
                    <span key={j}>{s}</span>
                  ) : view === 'template' ? (
                    <span key={j} className={`eco-expr src-${s.src}`} title={`from ${SRC_LABEL[s.src]}`}>
                      {s.expr}
                    </span>
                  ) : (
                    <motion.span
                      key={`${j}-${s.value}`}
                      className={`eco-val src-${s.src}`}
                      title={`from ${SRC_LABEL[s.src]}`}
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                    >
                      {s.value}
                    </motion.span>
                  ),
                )}
              </motion.div>
            )
          })}
        </AnimatePresence>
      </div>

      <div className="eco-legend">
        {(['chart', 'file', 'set', 'chartmeta', 'release'] as const).map((s) => (
          <span key={s} className={`eco-key src-${s}`}>
            <i />
            {SRC_LABEL[s]}
          </span>
        ))}
      </div>
    </div>
  )
}
