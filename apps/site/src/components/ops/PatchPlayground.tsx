import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { Chips, Segment } from './ui'

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }
type Obj = { [k: string]: Json }
type PatchType = 'strategic' | 'merge' | 'json'
type Op = { op: 'add' | 'replace' | 'remove'; path: string; value?: Json }

const LIVE: Obj = {
  spec: {
    replicas: 3,
    template: {
      spec: {
        containers: [
          { name: 'web', image: 'acme/web:2.4', livenessProbe: { httpGet: { path: '/healthz', port: 8080 } } },
          { name: 'proxy', image: 'envoy:1.31' },
        ],
        tolerations: [{ key: 'dedicated', value: 'web', effect: 'NoSchedule' }],
      },
    },
  },
}

const tpl = (spec: Obj): Obj => ({ spec: { template: { spec } } })

interface Preset {
  label: string
  /** The same intent written as a merge-style document, used by strategic and merge patches. */
  doc: Obj
  ops: Op[]
  notes: Record<PatchType, string>
}

const PRESETS: Record<string, Preset> = {
  image: {
    label: 'New image for web',
    doc: tpl({ containers: [{ name: 'web', image: 'acme/web:2.5' }] }),
    ops: [{ op: 'replace', path: '/spec/template/spec/containers/0/image', value: 'acme/web:2.5' }],
    notes: {
      strategic: 'containers has the merge strategy with name as its key, so your one entry merged into the web container. proxy and the probe are untouched.',
      merge: 'A JSON merge patch replaces any list you send. Your one-entry list became the whole containers list: proxy is gone, and so is web’s probe.',
      json: 'Exact, but positional: /containers/0 is whatever container is first. If someone reorders the list, this patches proxy instead.',
    },
  },
  toleration: {
    label: 'Add a toleration',
    doc: tpl({ tolerations: [{ key: 'spot', operator: 'Exists', effect: 'NoSchedule' }] }),
    ops: [{ op: 'add', path: '/spec/template/spec/tolerations/-', value: { key: 'spot', operator: 'Exists', effect: 'NoSchedule' } }],
    notes: {
      strategic: 'Surprise: tolerations has no merge strategy, so even a strategic merge patch replaces the list. The dedicated toleration is gone.',
      merge: 'Lists are always replaced in a merge patch, so the existing toleration is gone.',
      json: 'The - at the end of the path means “append”. This is the one patch type that adds to a list without knowing or replacing what is there.',
    },
  },
  probe: {
    label: 'Remove the probe',
    doc: tpl({ containers: [{ name: 'web', livenessProbe: null }] }),
    ops: [{ op: 'remove', path: '/spec/template/spec/containers/0/livenessProbe' }],
    notes: {
      strategic: 'null deletes a field. Because the entry is matched by name, only web’s probe goes.',
      merge: 'The list is replaced by one container that has only a name. The API server rejects the result, so nothing changes, which is the lucky outcome.',
      json: 'remove deletes exactly the path you name, and fails if it doesn’t exist.',
    },
  },
  replicas: {
    label: 'Scale to 5',
    doc: { spec: { replicas: 5 } },
    ops: [{ op: 'replace', path: '/spec/replicas', value: 5 }],
    notes: {
      strategic: 'For plain fields all three types do the same thing. The differences are all about lists.',
      merge: 'For plain fields all three types do the same thing. The differences are all about lists.',
      json: 'For plain fields all three types do the same thing. The differences are all about lists.',
    },
  },
}
type PresetId = keyof typeof PRESETS

const CONTENT_TYPE: Record<PatchType, string> = {
  strategic: 'application/strategic-merge-patch+json',
  merge: 'application/merge-patch+json',
  json: 'application/json-patch+json',
}

/**
 * Apply the same change as a strategic merge patch, a JSON merge patch or a JSON patch to a live Deployment,
 * and diff the result. Lessons use it as <PatchPlayground />.
 */
export function PatchPlayground() {
  const [preset, setPreset] = useState<PresetId>('image')
  const [type, setType] = useState<PatchType>('strategic')
  const p = PRESETS[preset]

  const { result, error } = useMemo(() => {
    try {
      const out = type === 'json' ? jsonPatch(LIVE, p.ops) : mergePatch(LIVE, p.doc, type === 'strategic' ? [] : null)
      const problem = validate(out)
      return problem ? { result: LIVE, error: problem } : { result: out, error: '' }
    } catch (e) {
      return { result: LIVE, error: (e as Error).message }
    }
  }, [p, type])

  const diff = useMemo(() => lineDiff(toYaml(LIVE), toYaml(result)), [result])
  const body = type === 'json' ? JSON.stringify(p.ops) : JSON.stringify(p.doc)
  const typeFlag = type === 'strategic' ? '' : ` --type=${type}`
  const lost = diff.filter((d) => d.kind === 'del').length
  const added = diff.filter((d) => d.kind === 'add').length

  return (
    <div className="dg ops ops-patch">
      <Chips label="Change" value={preset} options={Object.keys(PRESETS) as PresetId[]} onChange={setPreset} format={(id) => PRESETS[id].label} />
      <Segment label="--type" value={type} options={['strategic', 'merge', 'json'] as const} onChange={setType} />

      <div className="ops-patch-grid">
        <div className="ops-term ops-patch-cmd">
          <div className="ops-caption">You send</div>
          <AnimatePresence mode="wait">
            <motion.pre key={preset + type} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <span className="ops-dollar">$</span> kubectl patch deployment web{typeFlag} -p &apos;{body}&apos;
              {'\n\n'}
              <span className="ops-muted">PATCH /apis/apps/v1/namespaces/default/deployments/web{'\n'}Content-Type: {CONTENT_TYPE[type]}</span>
            </motion.pre>
          </AnimatePresence>
          <div className={`ops-patch-status${error ? ' is-bad' : ''}`}>{error || 'deployment.apps/web patched'}</div>
        </div>

        <div className="ops-term ops-patch-result">
          <div className="ops-caption">
            Live object after the patch
            <span className="ops-patch-counts">
              {added > 0 && <span className="ops-add-c">+{added}</span>}
              {lost > 0 && <span className="ops-del-c">−{lost}</span>}
            </span>
          </div>
          <div className="ops-diff" aria-label="Diff of the live object">
            <AnimatePresence initial={false}>
              {diff.map((d) => (
                <motion.div
                  key={`${d.kind}-${d.key}`}
                  layout="position"
                  className={`ops-diff-line is-${d.kind}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25 }}
                >
                  <span className="ops-diff-mark">{d.kind === 'add' ? '+' : d.kind === 'del' ? '−' : ' '}</span>
                  <span>{d.text}</span>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.p key={preset + type} className="dg-note" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
          {p.notes[type]}
        </motion.p>
      </AnimatePresence>
    </div>
  )
}

const isObj = (v: Json | undefined): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** RFC 7386 merge patch, or a strategic merge patch when `path` is an array: then lists named containers merge by name. */
function mergePatch(target: Json, patch: Json, path: string[] | null): Json {
  if (!isObj(patch)) return patch
  const out: Obj = isObj(target) ? { ...target } : {}
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k]
    else if (path && k === 'containers' && Array.isArray(v) && Array.isArray(out[k])) out[k] = mergeByName(out[k] as Json[], v, [...path, k])
    else out[k] = mergePatch(out[k] ?? null, v, path && [...path, k])
  }
  return out
}

function mergeByName(live: Json[], patch: Json[], path: string[]): Json[] {
  const out = [...live]
  for (const item of patch) {
    const name = isObj(item) ? item.name : undefined
    const i = out.findIndex((x) => isObj(x) && x.name === name)
    if (i >= 0) out[i] = mergePatch(out[i], item, path)
    else out.push(item)
  }
  return out
}

/** RFC 6902 JSON patch with the add, replace and remove operations. */
function jsonPatch(doc: Json, ops: Op[]): Json {
  const out = structuredClone(doc)
  for (const o of ops) {
    const keys = o.path.split('/').slice(1)
    const last = keys.pop()!
    let parent: Json = out
    for (const k of keys) parent = Array.isArray(parent) ? parent[Number(k)] : isObj(parent) ? parent[k] : undefined!
    if (parent === undefined || parent === null) throw new Error(`The request is invalid: the server rejected our request due to an error in our request`)
    if (Array.isArray(parent)) {
      const i = last === '-' ? parent.length : Number(last)
      if (o.op === 'add') parent.splice(i, 0, o.value!)
      else if (o.op === 'replace') parent[i] = o.value!
      else parent.splice(i, 1)
    } else if (isObj(parent)) {
      if (o.op === 'remove') delete parent[last]
      else parent[last] = o.value!
    }
  }
  return out
}

function validate(obj: Json): string {
  const ctrs = ((((obj as Obj).spec as Obj).template as Obj).spec as Obj).containers as Obj[]
  const i = ctrs.findIndex((c) => !c.image)
  return i >= 0 ? `The Deployment "web" is invalid: spec.template.spec.containers[${i}].image: Required value` : ''
}

function toYaml(v: Json, indent = 0): string[] {
  const pad = ' '.repeat(indent)
  if (Array.isArray(v)) {
    return v.flatMap((item) => {
      const lines = isObj(item) || Array.isArray(item) ? toYaml(item, indent + 2) : [`${pad}  ${scalar(item)}`]
      return [`${pad}- ${lines[0].trimStart()}`, ...lines.slice(1)]
    })
  }
  if (isObj(v)) {
    return Object.entries(v).flatMap(([k, val]) =>
      isObj(val) || Array.isArray(val) ? [`${pad}${k}:`, ...toYaml(val, Array.isArray(val) ? indent : indent + 2)] : [`${pad}${k}: ${scalar(val)}`],
    )
  }
  return [pad + scalar(v)]
}

function scalar(v: Json) {
  return typeof v === 'string' && /^[\d/]|:/.test(v) ? JSON.stringify(v) : String(v)
}

interface DiffLine {
  kind: 'same' | 'add' | 'del'
  text: string
  key: string
}

/** A longest-common-subsequence line diff, with stable keys so unchanged lines don't re-animate. */
function lineDiff(a: string[], b: string[]): DiffLine[] {
  const m = a.length
  const n = b.length
  const lcs = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) out.push({ kind: 'same', text: a[i], key: `a${i}` }), i++, j++
    else if (j < n && (i >= m || lcs[i][j + 1] > lcs[i + 1][j])) out.push({ kind: 'add', text: b[j], key: `b${j}-${b[j]}` }), j++
    else out.push({ kind: 'del', text: a[i], key: `a${i}` }), i++
  }
  return out
}
