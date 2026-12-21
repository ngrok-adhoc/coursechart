import { motion } from 'motion/react'
import { useState } from 'react'

type Field = 'nodePort' | 'port' | 'targetPort' | 'containerPort'

const FIELDS: { id: Field; value: string; where: string; text: string }[] = [
  {
    id: 'nodePort',
    value: '31080',
    where: 'every node',
    text: 'Only NodePort and LoadBalancer Services have one. Every node listens on it and forwards to the Service, so it is how traffic from outside gets in. Kubernetes picks it from 30000–32767 unless you set it.',
  },
  {
    id: 'port',
    value: '80',
    where: 'the Service',
    text: 'The port clients use with the Service’s name or cluster IP: web:80. It belongs to the Service, so you can keep it at 80 whatever the app inside listens on.',
  },
  {
    id: 'targetPort',
    value: 'http',
    where: 'each pod',
    text: 'Where the Service sends traffic on each pod. A number is used as is. A name like http is looked up in each pod’s container ports. Leave it out and it equals port.',
  },
  {
    id: 'containerPort',
    value: '8080',
    where: 'the container',
    text: 'Declares that the container listens on 8080 and names it http. The app opens the port; the declaration documents it and gives targetPort a name to find.',
  },
]

interface Line {
  text: string
  field?: Field
  depth?: number
}

const SERVICE: Line[] = [
  { text: 'kind: Service' },
  { text: 'spec:' },
  { text: 'type: NodePort', depth: 1 },
  { text: 'selector: { app: web }', depth: 1 },
  { text: 'ports:', depth: 1 },
  { text: '- name: http', depth: 2 },
  { text: 'nodePort: 31080', field: 'nodePort', depth: 3 },
  { text: 'port: 80', field: 'port', depth: 3 },
  { text: 'targetPort: http', field: 'targetPort', depth: 3 },
]

const POD: Line[] = [
  { text: 'kind: Pod' },
  { text: 'metadata:' },
  { text: 'labels: { app: web }', depth: 1 },
  { text: 'spec:' },
  { text: 'containers:', depth: 1 },
  { text: '- name: web', depth: 2 },
  { text: 'ports:', depth: 3 },
  { text: '- name: http', field: 'targetPort', depth: 4 },
  { text: 'containerPort: 8080', field: 'containerPort', depth: 5 },
]

const HOPS: { field: Field; label: string; address: string }[] = [
  { field: 'nodePort', label: 'node', address: '192.168.0.11:31080' },
  { field: 'port', label: 'service web', address: '10.96.0.42:80' },
  { field: 'targetPort', label: 'pod', address: '10.244.1.7:8080' },
  { field: 'containerPort', label: 'container web', address: 'listens on 8080' },
]

/** The four port fields along one request's path, matched to the YAML that sets each. Lessons use it as <PortChain />. */
export function PortChain() {
  const [field, setField] = useState<Field>('port')
  const current = FIELDS.find((f) => f.id === field)!

  const yaml = (title: string, lines: Line[]) => (
    <div className="pc-yaml">
      <div className="dg-caption">{title}</div>
      <pre>
        {lines.map((l, i) => (
          <span key={i} className={`pc-line${l.field === field ? ' is-on' : ''}${l.field ? ' is-field' : ''}`} style={{ paddingLeft: `${(l.depth ?? 0) * 2}ch` }} onClick={l.field ? () => setField(l.field!) : undefined}>
            {l.text}
          </span>
        ))}
      </pre>
    </div>
  )

  return (
    <div className="dg sv">
      <div className="dg-tabs pc-tabs" role="tablist" aria-label="Port field">
        {FIELDS.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={f.id === field} className={f.id === field ? 'is-on' : undefined} onClick={() => setField(f.id)}>
            {f.id}
          </button>
        ))}
      </div>

      <ol className="pc-chain" aria-label="Path of one request">
        {HOPS.map((h, i) => (
          <li key={h.field} className={`pc-hop${h.field === field ? ' is-on' : ''}`} onClick={() => setField(h.field)}>
            {i > 0 && (
              <span className="pc-link" aria-hidden>
                <i />
              </span>
            )}
            <span className="pc-label">{h.label}</span>
            <code className="pc-address">{h.address}</code>
            <span className="pc-field">{h.field}</span>
          </li>
        ))}
      </ol>

      <motion.p key={field} className="dg-note pc-text" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
        <b>
          {current.id}: {current.value}
        </b>{' '}
        <span className="sv-dim">on {current.where}.</span> {current.text}
      </motion.p>

      <div className="pc-files">
        {yaml('service.yaml', SERVICE)}
        {yaml('pod template', POD)}
      </div>
    </div>
  )
}
