import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type StopId = 'git' | 'api' | 'etcd' | 'node-a' | 'node-b' | 'pod'

interface Stop {
  id: StopId
  name: string
  where: string
  /** What the secret looks like here. */
  holds: (encrypted: boolean) => { text: string; tone: 'plain' | 'encoded' | 'cipher' | 'none' }
  readers: (encrypted: boolean) => string[]
}

const VALUE = 's3cr3t'
const B64 = 'czNjcjN0'

const stops: Stop[] = [
  {
    id: 'git',
    name: 'Manifest',
    where: 'db-secret.yaml in Git',
    holds: () => ({ text: `password: ${B64}`, tone: 'encoded' }),
    readers: () => ['Everyone who can clone the repo, forever, including its history', 'CI logs that print the file'],
  },
  {
    id: 'api',
    name: 'API server',
    where: 'kube-apiserver',
    holds: () => ({ text: `GET → password: ${B64}`, tone: 'encoded' }),
    readers: () => [
      'Anyone with get on this Secret',
      'Anyone with list or watch on Secrets in the namespace: they get every value, not just names',
      'Anyone who can create a pod in the namespace, by mounting the Secret',
    ],
  },
  {
    id: 'etcd',
    name: 'etcd',
    where: '/registry/secrets/shop/db',
    holds: (enc) => (enc ? { text: 'k8s:enc:aescbc:v1:key1:ç·Ó\\t¼%Q‘äàlå±Mz', tone: 'cipher' } : { text: `…Opaque…password…${VALUE}…`, tone: 'plain' }),
    readers: (enc) =>
      enc
        ? ['Nobody without the key. etcd snapshots and backups hold ciphertext', 'Root on a control plane host, which can read the key file. A KMS provider keeps the key off the host']
        : ['Anyone with etcd access, read-only included', 'Anyone holding an etcd snapshot or backup', 'Root on any control plane host'],
  },
  {
    id: 'node-a',
    name: 'node-a',
    where: 'runs the pod that mounts it',
    holds: () => ({ text: `tmpfs · ${VALUE}`, tone: 'plain' }),
    readers: () => ['The kubelet, which keeps a copy in memory-backed tmpfs, never on disk', 'Root on the node, and any privileged container on it', 'Gone when the pod is deleted'],
  },
  {
    id: 'node-b',
    name: 'node-b',
    where: 'runs no pod that needs it',
    holds: () => ({ text: 'never sent here', tone: 'none' }),
    readers: () => ['Nobody: the API server only sends a Secret to a node whose pods use it'],
  },
  {
    id: 'pod',
    name: 'Container',
    where: 'api in pod shop/api-7c9d',
    holds: () => ({ text: `/etc/db/password → ${VALUE}`, tone: 'plain' }),
    readers: () => ['Containers in the pod that mount the volume or set the env var. Other containers in the pod see nothing unless they ask for it', 'Anyone who can kubectl exec into the container', 'Your own logs, if the app prints it'],
  },
]

const order: StopId[][] = [['git'], ['api'], ['etcd'], ['node-a', 'node-b'], ['pod']]

/**
 * One Secret's path from a manifest in Git through the API server and etcd to a node and a container.
 * Tap a stop to see what the value looks like there and who can read it, and switch encryption at rest on and off.
 * Lessons use it as <SecretJourney />.
 */
export function SecretJourney() {
  const [encrypted, setEncrypted] = useState(false)
  const [active, setActive] = useState<StopId>('etcd')
  const [run, setRun] = useState(0)
  const stop = stops.find((s) => s.id === active)!
  const held = stop.holds(encrypted)

  return (
    <div className="dg cs cs-journey">
      <div className="cs-bar">
        <div className="dg-segment" role="radiogroup" aria-label="Encryption at rest">
          {[false, true].map((on) => (
            <button key={String(on)} type="button" role="radio" aria-checked={encrypted === on} className={encrypted === on ? 'is-on' : undefined} onClick={() => setEncrypted(on)}>
              {on ? 'encrypted at rest' : 'no encryption'}
            </button>
          ))}
        </div>
        <div className="dg-actions">
          <button type="button" onClick={() => setRun((r) => r + 1)}>
            kubectl apply <small>send it</small>
          </button>
        </div>
      </div>

      <ol className="cs-route" key={run}>
        {order.map((row, i) => (
          <li key={i} className="cs-hop">
            {i > 0 && (
              <span className="cs-wire" aria-hidden>
                {run > 0 && <motion.i initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 0.7, delay: (i - 1) * 0.55, times: [0, 0.1, 0.8, 1] }} className="cs-spark" />}
              </span>
            )}
            <div className="cs-row">
              {row.map((id) => {
                const s = stops.find((x) => x.id === id)!
                const h = s.holds(encrypted)
                return (
                  <motion.button
                    key={id}
                    type="button"
                    className={`cs-stop is-${h.tone}${active === id ? ' is-on' : ''}`}
                    onClick={() => setActive(id)}
                    aria-pressed={active === id}
                    initial={false}
                    animate={run > 0 ? { boxShadow: ['0 0 0 0 rgba(0,0,0,0)', '0 0 26px -6px var(--cs-c)', '0 0 0 0 rgba(0,0,0,0)'] } : undefined}
                    transition={{ duration: 0.8, delay: i * 0.55 }}
                  >
                    <span className="cs-stop-head">
                      <b>{s.name}</b>
                      <small>{s.where}</small>
                    </span>
                    <code>{h.text}</code>
                  </motion.button>
                )
              })}
            </div>
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        <motion.div key={`${active}-${encrypted}`} className={`cs-readers is-${held.tone}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
          <div className="cs-caption">
            Who can read it at <b>{stop.name}</b>
          </div>
          <ul>
            {stop.readers(encrypted).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
