import { LayoutGroup, motion } from 'motion/react'
import { useState } from 'react'

type Mode = 'kubeadm' | 'server' | 'agent'
type Store = 'sqlite' | 'etcd' | 'external'

interface Part {
  id: string
  /** The label in each mode; missing means the part isn't on this machine. */
  label: Partial<Record<Mode, string>>
  /** Which box it sits in for each mode. */
  box: Partial<Record<Mode, string>>
  /** Drawn dashed: nothing provides it until you install something. */
  missing?: Mode[]
}

const STORE: Record<Store, string> = { sqlite: 'sqlite', etcd: 'embedded etcd', external: 'MySQL / Postgres' }

const PARTS: Part[] = [
  { id: 'api', label: { kubeadm: 'kube-apiserver', server: 'apiserver' }, box: { kubeadm: 'static', server: 'proc' } },
  { id: 'cm', label: { kubeadm: 'kube-controller-manager', server: 'controller-manager' }, box: { kubeadm: 'static', server: 'proc' } },
  { id: 'sched', label: { kubeadm: 'kube-scheduler', server: 'scheduler' }, box: { kubeadm: 'static', server: 'proc' } },
  { id: 'store', label: { kubeadm: 'etcd', server: 'datastore' }, box: { kubeadm: 'static', server: 'proc' } },
  { id: 'kubelet', label: { kubeadm: 'kubelet', server: 'kubelet', agent: 'kubelet' }, box: { kubeadm: 'systemd', server: 'proc', agent: 'proc' } },
  { id: 'proxy', label: { kubeadm: 'kube-proxy', server: 'kube-proxy', agent: 'kube-proxy' }, box: { kubeadm: 'addons', server: 'proc', agent: 'proc' } },
  { id: 'cni', label: { kubeadm: 'CNI plugin', server: 'flannel', agent: 'flannel' }, box: { kubeadm: 'yours', server: 'proc', agent: 'proc' }, missing: ['kubeadm'] },
  { id: 'cri', label: { kubeadm: 'containerd', server: 'containerd', agent: 'containerd' }, box: { kubeadm: 'systemd', server: 'child', agent: 'child' } },
  { id: 'dns', label: { kubeadm: 'coredns', server: 'coredns' }, box: { kubeadm: 'addons', server: 'manifests' } },
  { id: 'ingress', label: { kubeadm: 'ingress controller', server: 'traefik' }, box: { kubeadm: 'yours', server: 'manifests' }, missing: ['kubeadm'] },
  { id: 'lb', label: { kubeadm: 'LoadBalancer', server: 'servicelb' }, box: { kubeadm: 'yours', server: 'manifests' }, missing: ['kubeadm'] },
  { id: 'storage', label: { kubeadm: 'storage provisioner', server: 'local-path' }, box: { kubeadm: 'yours', server: 'manifests' }, missing: ['kubeadm'] },
  { id: 'metrics', label: { kubeadm: 'metrics-server', server: 'metrics-server' }, box: { kubeadm: 'yours', server: 'manifests' }, missing: ['kubeadm'] },
]

const BOXES: Record<Mode, { id: string; title: string; note: string; main?: boolean }[]> = {
  kubeadm: [
    { id: 'systemd', title: 'systemd services', note: 'installed by you' },
    { id: 'static', title: 'static pods', note: 'written by kubeadm init' },
    { id: 'addons', title: 'add-ons', note: 'applied by kubeadm' },
    { id: 'yours', title: 'not included', note: 'pick and install your own' },
  ],
  server: [
    { id: 'proc', title: 'k3s server', note: 'one binary, one process', main: true },
    { id: 'child', title: 'started by k3s', note: 'bundled runtime' },
    { id: 'manifests', title: 'packaged add-ons', note: 'auto-deployed manifests' },
  ],
  agent: [
    { id: 'proc', title: 'k3s agent', note: 'no control plane, no datastore', main: true },
    { id: 'child', title: 'started by k3s', note: 'bundled runtime' },
  ],
}

/** The servers each datastore needs for a control plane that survives losing one of them. */
const TOPOLOGY: Record<Store, { servers: number; member: string; db?: boolean }> = {
  sqlite: { servers: 1, member: 'sqlite file' },
  etcd: { servers: 3, member: 'etcd member' },
  external: { servers: 2, member: 'stateless', db: true },
}

function apiState(store: Store, down: boolean): { up: boolean; text: string } {
  if (!down) return { up: true, text: store === 'etcd' ? 'API up · etcd 3/3' : 'API up' }
  if (store === 'sqlite') return { up: false, text: 'API down · the only server is gone' }
  if (store === 'etcd') return { up: true, text: 'API up · etcd 2/3, still a majority' }
  return { up: true, text: 'API up · server-2 answers, state is in the database' }
}

const MODES: { id: Mode; label: string }[] = [
  { id: 'kubeadm', label: 'kubeadm node' },
  { id: 'server', label: 'k3s server' },
  { id: 'agent', label: 'k3s agent' },
]

/**
 * The same control plane node built two ways. With kubeadm, Kubernetes is a set of separate services and pods and
 * several pieces are left to you. Switch to k3s and the pieces fly into one process, with add-ons bundled.
 */
export function K3sBinary() {
  const [mode, setMode] = useState<Mode>('kubeadm')
  const [store, setStore] = useState<Store>('sqlite')
  const [down, setDown] = useState(false)
  const topo = TOPOLOGY[store]
  const api = apiState(store, down)

  const label = (p: Part) => (p.id === 'store' && mode === 'server' ? STORE[store] : p.label[mode]!)

  return (
    <div className="dg sp sp-k3s">
      <div className="dg-controls">
        <span className="dg-segment" role="radiogroup" aria-label="Machine">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={m.id === mode} className={m.id === mode ? 'is-on' : undefined} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </span>
        {mode === 'server' && (
          <div className="dg-field">
            <span>datastore</span>
            <span className="dg-segment" role="radiogroup" aria-label="Datastore">
              {(Object.keys(STORE) as Store[]).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={s === store} className={s === store ? 'is-on' : undefined} onClick={() => {
                    setStore(s)
                    setDown(false)
                  }}>
                  {s}
                </button>
              ))}
            </span>
          </div>
        )}
      </div>

      <LayoutGroup>
        <div className={`sp-k3s-boxes is-${mode}`}>
          {BOXES[mode].map((b) => {
            const parts = PARTS.filter((p) => p.box[mode] === b.id)
            return (
              <motion.section layout key={`${mode}-${b.id}`} className={`sp-k3s-box${b.main ? ' is-main' : ''}${b.id === 'yours' ? ' is-yours' : ''}`} aria-label={b.title}>
                <motion.div layout="position" className="sp-k3s-head">
                  <span>{b.title}</span>
                  <span className="sp-dim">{b.note}</span>
                </motion.div>
                <div className="sp-k3s-parts">
                  {parts.map((p) => (
                    <motion.span
                      key={p.id}
                      layoutId={`k3s-${p.id}`}
                      className={`sp-k3s-part is-${p.id}${p.missing?.includes(mode) ? ' is-missing' : ''}`}
                      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
                    >
                      {label(p)}
                    </motion.span>
                  ))}
                </div>
              </motion.section>
            )
          })}
        </div>
      </LayoutGroup>

      {mode === 'server' && (
        <section className="sp-k3s-topo" aria-label="Cluster layout for this datastore">
          <div className="sp-k3s-topo-head">
            <span className="sp-caption">the whole cluster</span>
            <span className={`sp-k3s-api${api.up ? '' : ' is-down'}`}>{api.text}</span>
          </div>
          <div className="sp-k3s-machines">
            {Array.from({ length: topo.servers }, (_, i) => {
              const off = down && i === 0
              return (
                <motion.div layout key={`${store}-s${i}`} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className={`sp-k3s-machine is-server${off ? ' is-off' : ''}`}>
                  <strong>server-{i + 1}</strong>
                  <span>{off ? 'powered off' : topo.member}</span>
                </motion.div>
              )
            })}
            {topo.db && (
              <motion.div layout key="db" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="sp-k3s-machine is-db">
                <strong>database</strong>
                <span>MySQL or Postgres</span>
              </motion.div>
            )}
            {[1, 2].map((n) => (
              <motion.div layout key={`a${n}`} className="sp-k3s-machine is-agent">
                <strong>agent-{n}</strong>
                <span>{api.up ? 'pods running' : 'pods still run'}</span>
              </motion.div>
            ))}
          </div>
          <div className="dg-actions">
            <button type="button" onClick={() => setDown((d) => !d)}>
              {down ? 'Power server-1 back on' : 'Power off server-1'}
            </button>
          </div>
        </section>
      )}

      <p className="dg-note" aria-live="polite">
        {mode === 'kubeadm'
          ? 'Eight separate pieces to run and upgrade, and five jobs nobody has done yet: networking, ingress, load balancers, storage and metrics.'
          : mode === 'server'
            ? store === 'sqlite'
              ? down
                ? 'With sqlite the one server is the whole control plane. Pods on the agents keep running, but nothing can be scheduled, scaled or replaced until it’s back.'
                : 'One server with sqlite, the default. Simple, but that one machine is the whole control plane.'
              : store === 'etcd'
                ? down
                  ? 'Two of three etcd members still agree, so the API keeps working. Lose a second server and it stops.'
                  : 'Embedded etcd: start the first server with --cluster-init, then join more. Use an odd number, three or more, to keep quorum.'
                : down
                  ? 'Any server can answer, because the state lives in the database. Now the database is the part to keep highly available.'
                  : 'An external database holds the state, so the k3s servers themselves keep nothing that can’t be replaced.'
            : 'An agent runs only what a worker needs. It joins a server with a URL and a token, and runs your pods.'}
      </p>
    </div>
  )
}
