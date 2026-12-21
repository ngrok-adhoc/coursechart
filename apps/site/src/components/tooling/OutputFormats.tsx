import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { YamlLines } from './YamlLines'

type Field = 'apiVersion' | 'kind' | 'name' | 'labels' | 'created' | 'node' | 'image' | 'phase' | 'ip' | 'ready' | 'restarts'

// The pod as the API server stores it, trimmed to the fields the formats below read.
const OBJECT: { text: string; field?: Field }[] = [
  { text: 'apiVersion: v1', field: 'apiVersion' },
  { text: 'kind: Pod', field: 'kind' },
  { text: 'metadata:' },
  { text: '  name: web', field: 'name' },
  { text: '  namespace: default' },
  { text: '  labels:' },
  { text: '    app: web', field: 'labels' },
  { text: '  creationTimestamp: "2026-12-21T09:12:03Z"', field: 'created' },
  { text: 'spec:' },
  { text: '  nodeName: node-a', field: 'node' },
  { text: '  containers:' },
  { text: '  - name: web' },
  { text: '    image: nginx:1.27', field: 'image' },
  { text: '  - name: agent' },
  { text: '    image: fluent/fluent-bit:3.1', field: 'image' },
  { text: 'status:' },
  { text: '  phase: Running', field: 'phase' },
  { text: '  podIP: 10.244.1.7', field: 'ip' },
  { text: '  containerStatuses:' },
  { text: '  - name: agent' },
  { text: '    ready: true', field: 'ready' },
  { text: '    restartCount: 0', field: 'restarts' },
  { text: '  - name: web' },
  { text: '    ready: true', field: 'ready' },
  { text: '    restartCount: 0', field: 'restarts' },
]

interface Format {
  id: string
  flag: string
  /** Fields the output is built from. `all` lights up the whole object. */
  reads: Field[] | 'all'
  output: string
  note: string
}

const TABLE_NOTE = 'The server builds this table. READY and AGE are worked out from the fields, not stored.'

const FORMATS: Format[] = [
  {
    id: 'table',
    flag: '',
    reads: ['name', 'ready', 'phase', 'restarts', 'created'],
    output: `NAME   READY   STATUS    RESTARTS   AGE
web    2/2     Running   0          3h`,
    note: TABLE_NOTE,
  },
  {
    id: 'wide',
    flag: '-o wide',
    reads: ['name', 'ready', 'phase', 'restarts', 'created', 'ip', 'node'],
    output: `NAME   READY   STATUS    RESTARTS   AGE   IP           NODE     NOMINATED NODE   READINESS GATES
web    2/2     Running   0          3h    10.244.1.7   node-a   <none>           <none>`,
    note: 'The same table with extra columns. For pods that means the IP and the node.',
  },
  {
    id: 'name',
    flag: '-o name',
    reads: ['kind', 'name'],
    output: 'pod/web',
    note: 'Just type/name, one per line: made for piping into another command.',
  },
  {
    id: 'yaml',
    flag: '-o yaml',
    reads: 'all',
    output: `apiVersion: v1
kind: Pod
metadata:
  creationTimestamp: "2026-12-21T09:12:03Z"
  labels:
    app: web
  name: web
  namespace: default
  resourceVersion: "48211"
  uid: 3f1c2e7a-…
spec:
  containers:
  …`,
    note: 'The whole object, every field, including the ones the server filled in. Good for saving a copy or reading status.',
  },
  {
    id: 'json',
    flag: '-o json',
    reads: 'all',
    output: `{
    "apiVersion": "v1",
    "kind": "Pod",
    "metadata": {
        "creationTimestamp": "2026-12-21T09:12:03Z",
        "labels": {
            "app": "web"
        },
        "name": "web",
        …`,
    note: 'The same object as JSON, ready for jq.',
  },
  {
    id: 'jsonpath-ip',
    flag: "-o jsonpath='{.status.podIP}'",
    reads: ['ip'],
    output: '10.244.1.7',
    note: 'A JSONPath picks fields out of the object. Here, one value and nothing else.',
  },
  {
    id: 'jsonpath-images',
    flag: "-o jsonpath='{.spec.containers[*].image}'",
    reads: ['image'],
    output: 'nginx:1.27 fluent/fluent-bit:3.1',
    note: '[*] walks every item in a list and prints each match.',
  },
  {
    id: 'columns',
    flag: '-o custom-columns=NAME:.metadata.name,NODE:.spec.nodeName,IP:.status.podIP',
    reads: ['name', 'node', 'ip'],
    output: `NAME   NODE     IP
web    node-a   10.244.1.7`,
    note: 'Your own table: a header and a JSONPath for each column.',
  },
]

const LABELS: Record<string, string> = {
  table: 'default',
  wide: 'wide',
  name: 'name',
  yaml: 'yaml',
  json: 'json',
  'jsonpath-ip': 'jsonpath',
  'jsonpath-images': 'jsonpath [*]',
  columns: 'custom-columns',
}

/**
 * One pod, eight ways to print it. Pick an output format to see what kubectl prints and which of the
 * object's fields it came from. Lessons use it as <OutputFormats />.
 */
export function OutputFormats() {
  const [id, setId] = useState('table')
  const format = FORMATS.find((f) => f.id === id)!
  const lit = (field?: Field) => format.reads === 'all' || (!!field && format.reads.includes(field))

  return (
    <div className="dg tl">
      <div className="tl-chips" role="radiogroup" aria-label="Output format">
        {FORMATS.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={f.id === id} className={f.id === id ? 'is-on' : undefined} onClick={() => setId(f.id)}>
            {LABELS[f.id]}
          </button>
        ))}
      </div>

      <div className="tl-term tl-term--prompt tl-wrap">
        <span className="tl-dollar">$</span> kubectl get pod web {format.flag && <span className="tl-flag">{format.flag}</span>}
      </div>

      <div className="tl-formats">
        <div className="tl-object" aria-label="The pod as stored">
          <div className="dg-caption">The object in the API</div>
          <YamlLines lines={OBJECT.map((line) => ({ text: line.text, tone: format.reads === 'all' ? 'ref' : lit(line.field) ? 'lit' : undefined }))} />
        </div>
        <div className="tl-printed">
          <div className="dg-caption">What kubectl prints</div>
          <div className="tl-term tl-term--out">
            <AnimatePresence mode="wait" initial={false}>
              <motion.pre key={id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
                {format.output}
              </motion.pre>
            </AnimatePresence>
          </div>
          <p className="tl-req-note">{format.note}</p>
        </div>
      </div>
    </div>
  )
}
