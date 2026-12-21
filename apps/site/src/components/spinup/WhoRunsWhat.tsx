import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Owner = 'you' | 'shared' | 'provider' | 'none'
type Kind = 'local' | 'metal' | 'vms' | 'managed' | 'auto'

interface Option {
  id: Kind
  label: string
  examples: string
}

const OPTIONS: Option[] = [
  { id: 'local', label: 'Local', examples: 'kind, k3d, minikube on your laptop or a CI runner' },
  { id: 'metal', label: 'Bare metal', examples: 'kubeadm or k3s on machines you own' },
  { id: 'vms', label: 'Cloud VMs', examples: 'kubeadm or k3s on rented virtual machines' },
  { id: 'managed', label: 'Managed', examples: 'EKS, AKS, GKE Standard, DOKS' },
  { id: 'auto', label: 'Managed nodes too', examples: 'GKE Autopilot, EKS Auto Mode, AKS Automatic' },
]

interface Layer {
  name: string
  cells: Record<Kind, [Owner, string]>
}

/** Top to bottom: from your app down to the hardware. */
const LAYERS: Layer[] = [
  {
    name: 'Your workloads',
    cells: {
      local: ['you', 'Always yours: manifests, images, requests and limits.'],
      metal: ['you', 'Always yours: manifests, images, requests and limits.'],
      vms: ['you', 'Always yours: manifests, images, requests and limits.'],
      managed: ['you', 'Always yours: manifests, images, requests and limits.'],
      auto: ['you', 'Always yours. Your pod requests now also decide what compute you pay for.'],
    },
  },
  {
    name: 'Load balancers',
    cells: {
      local: ['none', 'No cloud to ask. Map ports to the host, or use helpers such as minikube tunnel.'],
      metal: ['you', 'Nothing fulfils type: LoadBalancer until you install something like MetalLB.'],
      vms: ['you', 'Works only once you install and run your cloud’s cloud-controller-manager.'],
      managed: ['provider', 'A LoadBalancer Service gets a real cloud load balancer automatically.'],
      auto: ['provider', 'A LoadBalancer Service gets a real cloud load balancer automatically.'],
    },
  },
  {
    name: 'Add-ons',
    cells: {
      local: ['provider', 'The tool installs a CNI plugin, CoreDNS and a local storage class for you.'],
      metal: ['you', 'kubeadm installs CoreDNS and kube-proxy. You pick and install the CNI, storage and the rest.'],
      vms: ['you', 'kubeadm installs CoreDNS and kube-proxy. You pick and install the CNI, storage and the rest.'],
      managed: ['shared', 'The provider ships its CNI, CoreDNS and storage drivers. Ingress, monitoring and more are up to you.'],
      auto: ['shared', 'The provider ships networking, DNS and storage drivers. Ingress, monitoring and more are up to you.'],
    },
  },
  {
    name: 'Node scaling',
    cells: {
      local: ['none', 'Fixed. The node count is whatever the config file says.'],
      metal: ['you', 'Buy, rack and wire a machine, then join it.'],
      vms: ['you', 'Create a VM, install the runtime and kubelet, then join it.'],
      managed: ['shared', 'You define node pools and machine types. The provider’s autoscaler adds and removes VMs.'],
      auto: ['provider', 'The provider picks machine types and adds nodes from your pods’ requests.'],
    },
  },
  {
    name: 'Node upgrades',
    cells: {
      local: ['none', 'Nothing to upgrade. Delete the cluster and make one with a newer node image.'],
      metal: ['you', 'Drain, patch the OS, upgrade the kubelet, uncordon. One node at a time.'],
      vms: ['you', 'Drain, patch the OS, upgrade the kubelet, uncordon. Or replace the VM.'],
      managed: ['shared', 'The provider ships node images and runs the rollout. You choose when, or turn on auto-upgrade.'],
      auto: ['provider', 'The provider patches and replaces nodes for you, within maintenance windows you set.'],
    },
  },
  {
    name: 'Control plane upgrades',
    cells: {
      local: ['none', 'Recreate the cluster with a newer node image.'],
      metal: ['you', 'kubeadm upgrade, one control plane node at a time, inside the version skew rules.'],
      vms: ['you', 'kubeadm upgrade, one control plane node at a time, inside the version skew rules.'],
      managed: ['shared', 'The provider performs it. You trigger it or pick a release channel, and test first.'],
      auto: ['provider', 'Upgraded automatically on a release channel.'],
    },
  },
  {
    name: 'Control plane and etcd',
    cells: {
      local: ['provider', 'The tool starts it inside a container or VM. If it breaks, you delete it.'],
      metal: ['you', 'You run the API servers, etcd members, backups and certificates.'],
      vms: ['you', 'You run the API servers, etcd members, backups and certificates.'],
      managed: ['provider', 'Run, replicated and backed up by the provider. You never see these machines.'],
      auto: ['provider', 'Run, replicated and backed up by the provider. You never see these machines.'],
    },
  },
  {
    name: 'Machines and network',
    cells: {
      local: ['you', 'Your laptop or the CI runner. Its CPU and memory are the whole cluster.'],
      metal: ['you', 'Power, disks, switches, IP ranges and spare parts.'],
      vms: ['provider', 'The cloud runs the hardware. You design the network and firewall rules.'],
      managed: ['provider', 'The cloud runs the hardware. You choose the network and region.'],
      auto: ['provider', 'The cloud runs the hardware. You choose the network and region.'],
    },
  },
]

const POS: Record<Owner, string> = { you: '0%', shared: '50%', provider: '100%', none: '50%' }
const WORD: Record<Owner, string> = { you: 'you', shared: 'shared', provider: 'done for you', none: 'n/a' }

/**
 * Who runs each layer of a cluster, from your workloads down to the hardware, for each way of getting one.
 * Pick a kind of cluster and the markers slide between "you" and "done for you". Tap a layer for the detail.
 */
export function WhoRunsWhat() {
  const [kind, setKind] = useState<Kind>('managed')
  const [layer, setLayer] = useState(5)
  const option = OPTIONS.find((o) => o.id === kind)!
  const yours = LAYERS.filter((l) => l.cells[kind][0] === 'you').length
  const half = LAYERS.filter((l) => l.cells[kind][0] === 'shared').length
  const [owner, note] = LAYERS[layer].cells[kind]

  return (
    <div className="dg sp sp-who">
      <div className="sp-chips" role="radiogroup" aria-label="Kind of cluster">
        {OPTIONS.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={o.id === kind} className={`sp-chip${o.id === kind ? ' is-on' : ''}`} onClick={() => setKind(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <p className="sp-who-examples">
        <span className="sp-caption">examples</span> {option.examples}
      </p>

      <div className="sp-who-axis" aria-hidden>
        <span>you run it</span>
        <span>done for you</span>
      </div>
      <ul className="sp-who-layers">
        {LAYERS.map((l, i) => {
          const [o] = l.cells[kind]
          return (
            <li key={l.name}>
              <button type="button" className={`sp-who-row is-${o}${i === layer ? ' is-sel' : ''}`} aria-pressed={i === layer} onClick={() => setLayer(i)}>
                <span className="sp-who-name">{l.name}</span>
                <span className="sp-who-track" aria-hidden>
                  <span className="sp-who-rail" />
                  <motion.span
                    className="sp-who-dot"
                    initial={false}
                    animate={{ left: POS[o], opacity: o === 'none' ? 0.35 : 1 }}
                    transition={{ type: 'spring', stiffness: 260, damping: 26, delay: i * 0.03 }}
                  />
                </span>
                <span className="sp-who-word">{WORD[o]}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className="sp-who-foot">
        <div className={`sp-who-note is-${owner}`} aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${kind}-${layer}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
              <span className="sp-caption">
                {LAYERS[layer].name} · {WORD[owner]}
              </span>
              <p>{note}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="sp-who-score">
          <span className="sp-caption">on your plate</span>
          <strong>
            <motion.span key={`${kind}-y`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
              {yours}
            </motion.span>
            <small> of {LAYERS.length}</small>
          </strong>
          <span className="sp-dim">{half ? `plus ${half} shared` : 'nothing shared'}</span>
        </div>
      </div>
    </div>
  )
}
