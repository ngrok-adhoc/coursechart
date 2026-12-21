import { motion } from 'motion/react'
import { useState } from 'react'

type Role = 'host' | 'port' | 'proto' | 'service' | 'namespace' | 'kind' | 'zone' | 'ip'

interface Kind {
  id: string
  label: string
  parts: { text: string; role: Role }[]
  answer: string
  note: string
  /** Shorter names that also work from a pod in the shop namespace, or null when there are none worth listing. */
  short: string[] | null
}

const ROLES: Record<Role, string> = {
  host: 'the pod’s hostname, set by a StatefulSet or spec.hostname',
  port: 'a named port on the Service, with an underscore',
  proto: 'the port’s protocol, with an underscore',
  service: 'the Service name',
  namespace: 'the namespace',
  kind: 'svc for Services, pod for pod IP records',
  zone: 'the cluster domain, cluster.local unless the cluster changes it',
  ip: 'the pod’s IP with dashes for dots',
}

const KINDS: Kind[] = [
  {
    id: 'service',
    label: 'Service',
    parts: [
      { text: 'web', role: 'service' },
      { text: 'shop', role: 'namespace' },
      { text: 'svc', role: 'kind' },
      { text: 'cluster.local', role: 'zone' },
    ],
    answer: 'A 10.96.0.42',
    note: 'A normal Service resolves to its one cluster IP.',
    short: ['web', 'web.shop', 'web.shop.svc'],
  },
  {
    id: 'headless',
    label: 'Headless',
    parts: [
      { text: 'db', role: 'service' },
      { text: 'data', role: 'namespace' },
      { text: 'svc', role: 'kind' },
      { text: 'cluster.local', role: 'zone' },
    ],
    answer: 'A 10.244.1.21 · A 10.244.2.22',
    note: 'A headless Service has no cluster IP, so its name resolves to the IPs of its ready pods.',
    short: ['db.data', 'db.data.svc'],
  },
  {
    id: 'pod',
    label: 'One pod',
    parts: [
      { text: 'db-0', role: 'host' },
      { text: 'db', role: 'service' },
      { text: 'data', role: 'namespace' },
      { text: 'svc', role: 'kind' },
      { text: 'cluster.local', role: 'zone' },
    ],
    answer: 'A 10.244.1.21',
    note: 'A pod with a hostname and a subdomain that matches a headless Service gets its own name. StatefulSets set both for you.',
    short: ['db-0.db.data'],
  },
  {
    id: 'srv',
    label: 'SRV',
    parts: [
      { text: '_http', role: 'port' },
      { text: '_tcp', role: 'proto' },
      { text: 'web', role: 'service' },
      { text: 'shop', role: 'namespace' },
      { text: 'svc', role: 'kind' },
      { text: 'cluster.local', role: 'zone' },
    ],
    answer: 'SRV 10 100 80 web.shop.svc.cluster.local.',
    note: 'An SRV query for a named port returns the port number and the name to connect to.',
    short: ['_http._tcp.web.shop'],
  },
  {
    id: 'ip',
    label: 'Pod IP',
    parts: [
      { text: '10-244-1-7', role: 'ip' },
      { text: 'shop', role: 'namespace' },
      { text: 'pod', role: 'kind' },
      { text: 'cluster.local', role: 'zone' },
    ],
    answer: 'A 10.244.1.7',
    note: 'Some DNS servers, including CoreDNS, also answer names built from a pod’s IP. Since you need the IP to build the name, it is rarely useful.',
    short: null,
  },
]

/** The parts of the DNS names Kubernetes publishes for Services and pods. Lessons use it as <DnsNames />. */
export function DnsNames() {
  const [id, setId] = useState('service')
  const [focus, setFocus] = useState<Role | null>(null)
  const kind = KINDS.find((k) => k.id === id)!
  const roles = kind.parts.map((p) => p.role)

  return (
    <div className="dg sv">
      <div className="dg-tabs pc-tabs" role="tablist" aria-label="Kind of record">
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="tab"
            aria-selected={k.id === id}
            className={k.id === id ? 'is-on' : undefined}
            onClick={() => {
              setId(k.id)
              setFocus(null)
            }}
          >
            {k.label}
          </button>
        ))}
      </div>

      <div className="dm-name" aria-label={kind.parts.map((p) => p.text).join('.')}>
        {kind.parts.map((p, i) => (
          <motion.span key={`${id}-${i}`} className="dm-seg" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
            <button
              type="button"
              className={`dm-part is-${p.role}${focus && focus !== p.role ? ' is-dim' : ''}`}
              onMouseEnter={() => setFocus(p.role)}
              onMouseLeave={() => setFocus(null)}
              onFocus={() => setFocus(p.role)}
              onBlur={() => setFocus(null)}
              onClick={() => setFocus(p.role)}
            >
              {p.text}
            </button>
            {i < kind.parts.length - 1 && <span className="dm-dot">.</span>}
          </motion.span>
        ))}
      </div>

      <div className="dm-answer">
        <span className="dg-caption">answer</span>
        <code>{kind.answer}</code>
      </div>

      <ul className="dm-legend">
        {roles.map((r) => (
          <li key={r} className={`${focus === r ? 'is-on' : ''}${focus && focus !== r ? ' is-dim' : ''}`}>
            <span className={`dm-swatch is-${r}`} />
            {ROLES[r]}
          </li>
        ))}
      </ul>

      <p className="dg-note">
        {kind.note}
        {kind.short && (
          <>
            {' '}
            From a pod in <code>shop</code>, these also work: {kind.short.map((s, i) => (
              <span key={s}>
                {i > 0 && ', '}
                <code>{s}</code>
              </span>
            ))}
            .
          </>
        )}
      </p>
    </div>
  )
}
