import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Tool = 'kind' | 'k3d' | 'minikube'
type Step = 'create' | 'deploy' | 'load' | 'delete'
type PodState = 'Pending' | 'ErrImagePull' | 'ImagePullBackOff' | 'Running'

interface NodeSpec {
  name: string
  role: string
  parts: string[]
  /** Runs your pods. */
  pods?: number
  /** Holds images, so `load` copies into it. */
  store?: boolean
}

interface ToolSpec {
  box: string
  boxNote: string
  nodes: NodeSpec[]
  cmd: Record<Step, string>
  explain: Record<Step, string>
}

const CP = ['apiserver', 'etcd', 'scheduler', 'controllers']

const TOOLS: Record<Tool, ToolSpec> = {
  kind: {
    box: 'Docker',
    boxNote: 'each node is a container',
    nodes: [
      { name: 'kind-control-plane', role: 'control plane', parts: [...CP, 'kubelet', 'containerd'], store: true },
      { name: 'kind-worker', role: 'worker', parts: ['kubelet', 'containerd'], pods: 1, store: true },
      { name: 'kind-worker2', role: 'worker', parts: ['kubelet', 'containerd'], pods: 1, store: true },
    ],
    cmd: {
      create: 'kind create cluster --config kind.yaml',
      deploy: 'kubectl create deployment my-app --image=my-app:dev --replicas=2',
      load: 'kind load docker-image my-app:dev',
      delete: 'kind delete cluster',
    },
    explain: {
      create: 'kind starts one container per node from a kindest/node image. Inside each, containerd and a kubelet run as if on a real machine.',
      deploy: 'Each node has its own containerd image store, separate from Docker on your machine.',
      load: 'kind copies the image out of your Docker into every node’s containerd store.',
      delete: 'The node containers are removed. Nothing is left behind but the images on your machine.',
    },
  },
  k3d: {
    box: 'Docker',
    boxNote: 'each k3s node is a container',
    nodes: [
      { name: 'k3d-dev-serverlb', role: 'load balancer', parts: ['proxy → servers'] },
      { name: 'k3d-dev-server-0', role: 'k3s server', parts: [...CP, 'kubelet', 'containerd'], store: true },
      { name: 'k3d-dev-agent-0', role: 'k3s agent', parts: ['kubelet', 'containerd'], pods: 1, store: true },
      { name: 'k3d-dev-agent-1', role: 'k3s agent', parts: ['kubelet', 'containerd'], pods: 1, store: true },
    ],
    cmd: {
      create: 'k3d cluster create dev --agents 2',
      deploy: 'kubectl create deployment my-app --image=my-app:dev --replicas=2',
      load: 'k3d image import my-app:dev -c dev',
      delete: 'k3d cluster delete dev',
    },
    explain: {
      create: 'k3d runs k3s in containers: a server, agents, and a small load balancer container that kubectl talks to.',
      deploy: 'The k3s nodes keep images in their own containerd, separate from Docker on your machine.',
      load: 'k3d imports the image from your Docker into every node of the cluster.',
      delete: 'The containers and the cluster’s network are removed.',
    },
  },
  minikube: {
    box: 'Docker (or a VM)',
    boxNote: 'the docker driver; VM drivers work the same way',
    nodes: [{ name: 'minikube', role: 'control plane + worker', parts: [...CP, 'kubelet', 'runtime'], pods: 2, store: true }],
    cmd: {
      create: 'minikube start --driver=docker',
      deploy: 'kubectl create deployment my-app --image=my-app:dev --replicas=2',
      load: 'minikube image load my-app:dev',
      delete: 'minikube delete',
    },
    explain: {
      create: 'minikube starts one node by default, inside a container or a virtual machine, and runs the whole cluster there.',
      deploy: 'The node has its own container runtime and image store, separate from your machine’s.',
      load: 'minikube copies the image from your machine into the node.',
      delete: 'The node container or VM is removed with everything in it.',
    },
  },
}

const PULL_FAIL = 'my-app:dev isn’t in the node’s store, so the kubelet tries docker.io/library/my-app:dev, which doesn’t exist.'

/**
 * A laptop running a local cluster with kind, k3d or minikube. Create the cluster, deploy an image you built
 * locally, and see why it fails to pull until you load the image into the nodes.
 */
export function LocalCluster() {
  const [tool, setTool] = useState<Tool>('kind')
  const [up, setUp] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [pod, setPod] = useState<PodState | null>(null)
  const [last, setLast] = useState<Step | null>(null)
  const spec = TOOLS[tool]

  const reset = (next: Tool) => {
    setTool(next)
    setUp(false)
    setLoaded(false)
    setPod(null)
    setLast(null)
  }

  // A pod walks Pending → Running, or Pending → ErrImagePull → ImagePullBackOff, and retries once the image arrives.
  useEffect(() => {
    if (!pod || pod === 'Running') return
    const next: PodState = loaded ? 'Running' : pod === 'Pending' ? 'ErrImagePull' : 'ImagePullBackOff'
    if (next === pod) return
    const id = window.setTimeout(() => setPod(next), pod === 'ImagePullBackOff' ? 900 : 1100)
    return () => window.clearTimeout(id)
  }, [pod, loaded])

  const act = (step: Step) => {
    setLast(step)
    if (step === 'create') setUp(true)
    if (step === 'deploy') setPod('Pending')
    if (step === 'load') setLoaded(true)
    if (step === 'delete') {
      setUp(false)
      setLoaded(false)
      setPod(null)
    }
  }

  const note =
    last === 'deploy' && loaded
      ? 'The image is already in each node’s store, so the pods start.'
      : last === 'deploy' && pod !== 'Running'
        ? PULL_FAIL
        : last
          ? spec.explain[last]
          : 'Start by creating a cluster.'
  const tone = pod === 'ErrImagePull' || pod === 'ImagePullBackOff' ? 'bad' : pod === 'Running' ? 'good' : undefined
  let podIndex = 0

  return (
    <div className="dg sp sp-local">
      <div className="sp-chips" role="radiogroup" aria-label="Tool">
        {(Object.keys(TOOLS) as Tool[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={t === tool} className={`sp-chip sp-mono${t === tool ? ' is-on' : ''}`} onClick={() => t !== tool && reset(t)}>
            {t}
          </button>
        ))}
      </div>

      <section className="sp-panel sp-laptop" aria-label="Your machine">
        <div className="sp-panel-head">
          <span>your machine</span>
          <span className="sp-dim">kubectl · docker build</span>
        </div>
        <div className="sp-laptop-body">
          <div className="sp-host-store">
            <span className="sp-caption">docker images</span>
            <span className="sp-image">my-app:dev</span>
          </div>

          <div className={`sp-engine${up ? ' is-up' : ''}`}>
            <div className="sp-engine-head">
              <span>{spec.box}</span>
              <span className="sp-dim">{spec.boxNote}</span>
            </div>
            <div className="sp-nodes">
              <AnimatePresence mode="popLayout">
                {up &&
                  spec.nodes.map((n, i) => {
                    const first = podIndex
                    podIndex += n.pods ?? 0
                    return (
                      <motion.div
                        key={`${tool}-${n.name}`}
                        className={`sp-node${n.pods ? ' is-worker' : ''}${!n.store ? ' is-lb' : ''}`}
                        initial={{ opacity: 0, scale: 0.92, y: 8 }}
                        animate={{ opacity: 1, scale: 1, y: 0, transition: { delay: i * 0.18 } }}
                        exit={{ opacity: 0, scale: 0.9, transition: { delay: (spec.nodes.length - i) * 0.08 } }}
                      >
                        <div className="sp-node-head">
                          <span className="sp-node-name">{n.name}</span>
                          <span className="sp-dim">{n.role}</span>
                        </div>
                        <div className="sp-parts">
                          {n.parts.map((p) => (
                            <span key={p} className={CP.includes(p) ? 'is-cp' : undefined}>
                              {p}
                            </span>
                          ))}
                        </div>
                        {n.store && (
                          <div className="sp-store">
                            <span className="sp-caption">images</span>
                            <AnimatePresence>
                              {loaded && (
                                <motion.span
                                  className="sp-image"
                                  initial={{ opacity: 0, y: -46, scale: 0.8 }}
                                  animate={{ opacity: 1, y: 0, scale: 1, transition: { delay: 0.1 + i * 0.15, type: 'spring', stiffness: 220, damping: 20 } }}
                                  exit={{ opacity: 0 }}
                                >
                                  my-app:dev
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </div>
                        )}
                        {!!n.pods && pod && (
                          <div className="sp-pods">
                            {Array.from({ length: n.pods }, (_, k) => (
                              <motion.span
                                key={k}
                                className={`sp-pod is-${pod.toLowerCase()}`}
                                initial={{ opacity: 0, scale: 0.6 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ delay: 0.1 * k }}
                              >
                                my-app-{['x2k4q', 'p8dzm'][first + k]}
                                <small>{pod}</small>
                              </motion.span>
                            ))}
                          </div>
                        )}
                      </motion.div>
                    )
                  })}
              </AnimatePresence>
              {!up && <p className="sp-empty">No cluster yet.</p>}
            </div>
          </div>
        </div>
      </section>

      <div className="dg-actions">
        <button type="button" disabled={up} onClick={() => act('create')}>
          Create cluster
        </button>
        <button type="button" disabled={!up || !!pod} onClick={() => act('deploy')}>
          Deploy my-app
        </button>
        <button type="button" disabled={!up || loaded} onClick={() => act('load')}>
          Load image
        </button>
        <button type="button" className="is-bad" disabled={!up} onClick={() => act('delete')}>
          Delete cluster
        </button>
      </div>

      <div className={`sp-term${tone ? ` is-${tone}` : ''}`} aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={`${tool}-${last}-${note}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            {last && <code>$ {spec.cmd[last]}</code>}
            <p>{note}</p>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
