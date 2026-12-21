import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Kubelet = 'waiting' | 'running'
type NodeStatus = 'NotReady' | 'Ready' | null

interface Machine {
  name: string
  kubelet: Kubelet
  pods: string[]
  status: NodeStatus
  /** Shows a token beam into this machine on this step. */
  joining?: boolean
}

interface Step {
  title: string
  on: string
  cmd: string
  text: string
  machines: Machine[]
  phases?: boolean
}

const PHASES = [
  'preflight',
  'certs',
  'kubeconfig',
  'etcd',
  'control-plane',
  'kubelet-start',
  'wait-control-plane',
  'upload-config',
  'upload-certs',
  'mark-control-plane',
  'bootstrap-token',
  'kubelet-finalize',
  'addon',
]

const STATIC = ['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler']

const idle = (name: string): Machine => ({ name, kubelet: 'waiting', pods: [], status: null })

const STEPS: Step[] = [
  {
    title: 'Prepare every machine',
    on: 'all machines',
    cmd: 'apt-get install -y containerd kubelet kubeadm kubectl',
    text: 'Each machine gets a container runtime, the kubelet and kubeadm. The kubelet restarts every few seconds: it has nothing to do until kubeadm tells it what to run.',
    machines: [idle('cp-1'), idle('worker-1'), idle('worker-2')],
  },
  {
    title: 'kubeadm init',
    on: 'cp-1',
    cmd: 'kubeadm init --control-plane-endpoint=k8s-api.example.internal:6443 \\\n  --pod-network-cidr=10.244.0.0/16',
    text: 'kubeadm checks the machine, generates certificates, writes the control plane as static pod manifests that the kubelet starts, then adds CoreDNS and kube-proxy. It prints a kubeadm join command with a fresh token.',
    phases: true,
    machines: [{ name: 'cp-1', kubelet: 'running', pods: [...STATIC, 'kube-proxy', 'coredns', 'coredns'], status: 'NotReady' }, idle('worker-1'), idle('worker-2')],
  },
  {
    title: 'Install a network plugin',
    on: 'cp-1',
    cmd: 'kubectl apply -f <your-cni>.yaml',
    text: 'Kubernetes doesn’t ship pod networking. Until a CNI plugin is installed the node stays NotReady and CoreDNS can’t start. The plugin runs as a DaemonSet, one pod per node.',
    machines: [{ name: 'cp-1', kubelet: 'running', pods: [...STATIC, 'kube-proxy', 'cni', 'coredns', 'coredns'], status: 'Ready' }, idle('worker-1'), idle('worker-2')],
  },
  {
    title: 'kubeadm join',
    on: 'worker-1, worker-2',
    cmd: 'kubeadm join k8s-api.example.internal:6443 --token abcdef.0123456789abcdef \\\n  --discovery-token-ca-cert-hash sha256:<hash>',
    text: 'Each worker uses the token to authenticate to the API server, and the hash to check it is talking to the right cluster. Its kubelet gets its own certificate and registers the node.',
    machines: [
      { name: 'cp-1', kubelet: 'running', pods: [...STATIC, 'kube-proxy', 'cni', 'coredns', 'coredns'], status: 'Ready' },
      { name: 'worker-1', kubelet: 'running', pods: ['kube-proxy'], status: 'NotReady', joining: true },
      { name: 'worker-2', kubelet: 'running', pods: ['kube-proxy'], status: 'NotReady', joining: true },
    ],
  },
  {
    title: 'DaemonSets reach the new nodes',
    on: 'cluster',
    cmd: 'kubectl get nodes',
    text: 'The CNI DaemonSet starts a pod on each new node, and they turn Ready. The cluster now has a single control plane node: fine for a lab, but losing cp-1 loses the API.',
    machines: [
      { name: 'cp-1', kubelet: 'running', pods: [...STATIC, 'kube-proxy', 'cni', 'coredns', 'coredns'], status: 'Ready' },
      { name: 'worker-1', kubelet: 'running', pods: ['kube-proxy', 'cni'], status: 'Ready' },
      { name: 'worker-2', kubelet: 'running', pods: ['kube-proxy', 'cni'], status: 'Ready' },
    ],
  },
]

/**
 * Three machines turn into a cluster with kubeadm, one step at a time: init the control plane, add a network
 * plugin, then join workers. Pods and the `kubectl get nodes` table change at each step.
 */
export function KubeadmBootstrap() {
  const [i, setI] = useState(0)
  const [phase, setPhase] = useState(PHASES.length)
  const step = STEPS[i]

  // Walk through kubeadm init's phases when its step opens.
  useEffect(() => {
    if (!step.phases) return
    setPhase(0)
    const id = window.setInterval(() => setPhase((p) => (p >= PHASES.length ? p : p + 1)), 230)
    return () => window.clearInterval(id)
  }, [step])
  const initDone = !step.phases || phase >= PHASES.length
  // During init, cp-1's kubelet starts once kubelet-start runs, and then launches the static pod manifests.
  const started = phase > PHASES.indexOf('kubelet-start')
  const shown = (m: Machine, j: number): Machine =>
    initDone || j > 0 ? m : { ...STEPS[0].machines[0], kubelet: started ? 'running' : 'waiting', pods: started ? STATIC : [] }

  return (
    <div className="dg sp sp-adm">
      <ol className="sp-steps" aria-label="Steps">
        {STEPS.map((s, j) => (
          <li key={s.title}>
            <button type="button" className={j === i ? 'is-on' : j < i ? 'is-done' : undefined} aria-current={j === i ? 'step' : undefined} onClick={() => setI(j)}>
              <span className="sp-step-n">{j + 1}</span>
              <span className="sp-step-t">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="sp-term" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={i} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
            <span className="sp-caption">on {step.on}</span>
            <code>
              {step.cmd.split('\n').map((l, k) => (
                <span key={k} className="sp-line">
                  {k === 0 ? '$ ' : '  '}
                  {l}
                </span>
              ))}
            </code>
            <p>{step.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>

      {step.phases && (
        <div className="sp-phases" aria-label="kubeadm init phases">
          {PHASES.map((p, k) => (
            <span key={p} className={k < phase ? 'is-done' : k === phase ? 'is-now' : undefined}>
              {p}
            </span>
          ))}
        </div>
      )}

      <div className="sp-machines">
        {step.machines.map((raw, j) => {
          const m = shown(raw, j)
          return (
            <section key={m.name} className={`sp-machine${m.status ? ` is-${m.status.toLowerCase()}` : ''}`} aria-label={m.name}>
              <div className="sp-node-head sp-machine-head">
                <span className="sp-node-name">{m.name}</span>
                <span className={`sp-kubelet is-${m.kubelet}`}>kubelet {m.kubelet === 'waiting' ? 'restarting' : 'running'}</span>
              </div>
              <AnimatePresence>
                {raw.joining && (
                  <motion.span
                    key={`beam-${i}`}
                    className="sp-beam"
                    aria-hidden
                    initial={{ scaleX: 0, opacity: 1 }}
                    animate={{ scaleX: 1, opacity: [1, 1, 0] }}
                    transition={{ duration: 1.1, delay: j * 0.25 }}
                  />
                )}
              </AnimatePresence>
              <div className="sp-mpods">
                <AnimatePresence initial={false}>
                  {m.pods.map((p, k) => (
                    <motion.span
                      key={`${p}-${k}`}
                      layout
                      className={`sp-mpod${STATIC.includes(p) ? ' is-static' : ''}${p === 'coredns' && i < 2 ? ' is-pending' : ''}${p === 'cni' ? ' is-cni' : ''}`}
                      initial={{ opacity: 0, scale: 0.7 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.7 }}
                      transition={{ delay: 0.05 * k + (raw.joining ? 0.6 : 0) }}
                    >
                      {p}
                    </motion.span>
                  ))}
                </AnimatePresence>
                {!m.pods.length && <span className="sp-dim sp-mpods-empty">no pods</span>}
              </div>
            </section>
          )
        })}
      </div>

      <section className="sp-panel" aria-label="kubectl get nodes">
        <div className="sp-panel-head">
          <span>kubectl get nodes</span>
          <span className="sp-dim">from cp-1</span>
        </div>
        <table className="sp-table">
          <thead>
            <tr>
              <th>NAME</th>
              <th>STATUS</th>
              <th>ROLES</th>
            </tr>
          </thead>
          <tbody>
            {step.machines
              .map((m, j) => shown(m, j))
              .filter((m) => m.status && initDone)
              .map((m) => (
                <motion.tr key={m.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <td>{m.name}</td>
                  <td className={m.status === 'Ready' ? 'is-good' : 'is-warn'}>{m.status}</td>
                  <td>{m.name.startsWith('cp') ? 'control-plane' : '<none>'}</td>
                </motion.tr>
              ))}
            {!initDone || i === 0 ? (
              <tr>
                <td colSpan={3} className="sp-dim">
                  {i === 0 ? 'No API server to ask yet.' : 'Waiting for the API server…'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>

      <div className="dg-actions">
        <button type="button" disabled={i === 0} onClick={() => setI(i - 1)}>
          Back
        </button>
        <button type="button" disabled={i === STEPS.length - 1} onClick={() => setI(i + 1)}>
          Next step
        </button>
        <button type="button" className="is-quiet" onClick={() => setI(0)}>
          Start over
        </button>
      </div>
    </div>
  )
}
