import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

type Part = 'kubectl' | 'apiserver' | 'etcd' | 'scheduler' | 'cm' | 'ccm' | 'kubelet1' | 'kubelet2' | 'runtime1' | 'runtime2' | 'proxy1' | 'proxy2'

const INFO: Record<string, { name: string; where: string; text: string }> = {
  kubectl: {
    name: 'kubectl',
    where: 'Your machine',
    text: 'kubectl, CI pipelines and every other client reach the cluster the same way: HTTP requests to the API server.',
  },
  apiserver: {
    name: 'kube-apiserver',
    where: 'Control plane',
    text: 'The front door. It serves the Kubernetes API, checks who is calling and whether each object is valid, and is the only component that reads and writes etcd. Every other component works by watching it.',
  },
  etcd: {
    name: 'etcd',
    where: 'Control plane',
    text: 'A consistent, highly available key-value store that holds all cluster data: every object you create and its status. Lose it without a backup and you lose the cluster.',
  },
  scheduler: {
    name: 'kube-scheduler',
    where: 'Control plane',
    text: 'Watches for new pods that have no node, and picks a node for each one based on resource requests, constraints, affinity and taints.',
  },
  cm: {
    name: 'kube-controller-manager',
    where: 'Control plane',
    text: 'Runs the built-in controllers in one process: the node controller, the Deployment, ReplicaSet and Job controllers, the EndpointSlice controller and more. Each is a loop that moves the current state toward the desired state.',
  },
  ccm: {
    name: 'cloud-controller-manager',
    where: 'Control plane, optional',
    text: "Connects the cluster to a cloud provider's API: load balancers, routes, and checking whether a dead node's VM still exists. A cluster on your own hardware or laptop doesn't have one.",
  },
  kubelet: {
    name: 'kubelet',
    where: 'Every node',
    text: 'The agent on each node. It takes the pods assigned to its node, makes sure their containers are running and healthy, and reports status and heartbeats back to the API server.',
  },
  runtime: {
    name: 'container runtime',
    where: 'Every node',
    text: 'The software that actually pulls images and runs containers, such as containerd or CRI-O. The kubelet drives it through the Container Runtime Interface (CRI).',
  },
  proxy: {
    name: 'kube-proxy',
    where: 'Every node, optional',
    text: 'Maintains network rules on the node so traffic sent to a Service reaches one of its pods. Some network plugins do this themselves and replace it.',
  },
}

const infoKey = (p: Part) => p.replace(/[12]$/, '')

interface PodChip {
  name: string
  node: 1 | 2 | null
  state: 'Pending' | 'ContainerCreating' | 'Running'
}

interface Step {
  hops: [Part, Part][]
  text: ReactNode
  /** Parts that glow during this step besides the hop ends. */
  glow?: Part[]
  stored?: string[]
  apiPods?: PodChip[]
  nodePods?: PodChip[]
}

const two = (state: PodChip['state'], nodes: boolean): PodChip[] => [
  { name: 'web-7c5d-4xk2p', node: nodes ? 1 : null, state },
  { name: 'web-7c5d-q9m7t', node: nodes ? 2 : null, state },
]

const APPLY: Step[] = [
  {
    hops: [['kubectl', 'apiserver']],
    text: (
      <>
        <code>kubectl apply -f web.yaml</code> sends a Deployment asking for 2 replicas to the API server. It checks who you are and whether the object is valid.
      </>
    ),
  },
  {
    hops: [['apiserver', 'etcd']],
    stored: ['deployment/web'],
    text: (
      <>
        The API server stores the Deployment in etcd and answers <code>deployment.apps/web created</code>. That is all <code>apply</code> does: record what you want. Nothing is running yet.
      </>
    ),
  },
  {
    hops: [
      ['apiserver', 'cm'],
      ['cm', 'apiserver'],
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…4xk2p', 'pod/web-…q9m7t'],
    apiPods: two('Pending', false),
    text: 'The Deployment controller, watching through the API server, sees the new Deployment and creates a ReplicaSet. The ReplicaSet controller creates 2 pods. They have no node yet, so they are Pending.',
  },
  {
    hops: [
      ['apiserver', 'scheduler'],
      ['scheduler', 'apiserver'],
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…4xk2p → node-1', 'pod/web-…q9m7t → node-2'],
    apiPods: two('Pending', true),
    text: 'The scheduler watches for pods with no node. It filters and scores the nodes, then writes its choice back to the API server: one pod to node-1, one to node-2.',
  },
  {
    hops: [
      ['apiserver', 'kubelet1'],
      ['apiserver', 'kubelet2'],
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…4xk2p → node-1', 'pod/web-…q9m7t → node-2'],
    apiPods: two('Pending', true),
    text: 'Each kubelet watches for pods bound to its own node, and sees its new pod.',
  },
  {
    hops: [
      ['kubelet1', 'runtime1'],
      ['kubelet2', 'runtime2'],
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…4xk2p → node-1', 'pod/web-…q9m7t → node-2'],
    apiPods: two('Pending', true),
    nodePods: two('ContainerCreating', true),
    text: 'The kubelet asks the container runtime to pull the image and start the containers.',
  },
  {
    hops: [
      ['kubelet1', 'apiserver'],
      ['kubelet2', 'apiserver'],
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…4xk2p → node-1 ✓', 'pod/web-…q9m7t → node-2 ✓'],
    apiPods: two('Running', true),
    nodePods: two('Running', true),
    text: (
      <>
        Each kubelet reports its pod's status back, and <code>kubectl get pods</code> shows both Running. Only the API server ever touched etcd, and no component told another what to do: each one
        watched for work and acted on it.
      </>
    ),
  },
]

const HEAL: Step[] = [
  {
    hops: [['kubectl', 'apiserver']],
    apiPods: [{ name: 'web-7c5d-q9m7t', node: 2, state: 'Running' }],
    nodePods: [{ name: 'web-7c5d-q9m7t', node: 2, state: 'Running' }],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…q9m7t → node-2 ✓'],
    text: (
      <>
        <code>kubectl delete pod web-7c5d-4xk2p</code>. The API server removes it, and node-1's kubelet stops its containers.
      </>
    ),
    glow: ['kubelet1'],
  },
  {
    hops: [
      ['apiserver', 'cm'],
      ['cm', 'apiserver'],
    ],
    apiPods: [
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
      { name: 'web-7c5d-z8w3n', node: null, state: 'Pending' },
    ],
    nodePods: [{ name: 'web-7c5d-q9m7t', node: 2, state: 'Running' }],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…q9m7t → node-2 ✓', 'pod/web-…z8w3n'],
    text: 'The ReplicaSet controller counts 1 pod where 2 are wanted, and creates a replacement with a new name.',
  },
  {
    hops: [
      ['apiserver', 'scheduler'],
      ['scheduler', 'apiserver'],
    ],
    apiPods: [
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
      { name: 'web-7c5d-z8w3n', node: 1, state: 'Pending' },
    ],
    nodePods: [{ name: 'web-7c5d-q9m7t', node: 2, state: 'Running' }],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…q9m7t → node-2 ✓', 'pod/web-…z8w3n → node-1'],
    text: 'The scheduler places the new pod. node-1 runs fewer pods now, so it scores higher.',
  },
  {
    hops: [
      ['apiserver', 'kubelet1'],
      ['kubelet1', 'runtime1'],
    ],
    apiPods: [
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
      { name: 'web-7c5d-z8w3n', node: 1, state: 'Pending' },
    ],
    nodePods: [
      { name: 'web-7c5d-z8w3n', node: 1, state: 'ContainerCreating' },
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…q9m7t → node-2 ✓', 'pod/web-…z8w3n → node-1'],
    text: "node-1's kubelet sees the pod bound to it and has the runtime start it.",
  },
  {
    hops: [['kubelet1', 'apiserver']],
    apiPods: [
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
      { name: 'web-7c5d-z8w3n', node: 1, state: 'Running' },
    ],
    nodePods: [
      { name: 'web-7c5d-z8w3n', node: 1, state: 'Running' },
      { name: 'web-7c5d-q9m7t', node: 2, state: 'Running' },
    ],
    stored: ['deployment/web', 'replicaset/web-7c5d', 'pod/web-…q9m7t → node-2 ✓', 'pod/web-…z8w3n → node-1 ✓'],
    text: 'Back to 2 running pods. You never asked for the replacement: the desired state still said 2, so the control loops closed the gap.',
  },
]

interface Pt {
  x: number
  y: number
}

/** Measures where each part sits inside the diagram, so beams can run between them at any width. */
function useAnchors() {
  const root = useRef<HTMLDivElement>(null)
  const els = useRef(new Map<Part, HTMLElement>())
  const [pts, setPts] = useState<Partial<Record<Part, DOMRect & Pt>>>({})
  const measure = useCallback(() => {
    const box = root.current?.getBoundingClientRect()
    if (!box) return
    const next: Partial<Record<Part, DOMRect & Pt>> = {}
    for (const [k, el] of els.current) {
      const r = el.getBoundingClientRect()
      next[k] = Object.assign(new DOMRect(r.left - box.left, r.top - box.top, r.width, r.height), { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 })
    }
    setPts(next)
  }, [])
  useLayoutEffect(() => {
    measure()
    const ro = new ResizeObserver(measure)
    if (root.current) ro.observe(root.current)
    return () => ro.disconnect()
  }, [measure])
  const ref = (k: Part) => (el: HTMLElement | null) => {
    if (el) els.current.set(k, el)
    else els.current.delete(k)
  }
  return { root, ref, pts, measure }
}

/** Where a beam from a should leave a's box towards b: the point on a's edge along the line between centres. */
function edge(a: DOMRect & Pt, b: Pt): Pt {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const sx = dx ? a.width / 2 / Math.abs(dx) : Infinity
  const sy = dy ? a.height / 2 / Math.abs(dy) : Infinity
  const s = Math.min(sx, sy, 1)
  return { x: a.x + dx * s, y: a.y + dy * s }
}

function Diagram({
  active,
  glow,
  hops,
  selected,
  onPick,
  stored,
  apiPods,
  nodePods,
  hopKey,
  pods = true,
}: {
  active?: Set<Part>
  glow?: Part[]
  hops: [Part, Part][]
  selected?: Part | null
  onPick?: (p: Part) => void
  stored: string[]
  apiPods: PodChip[]
  nodePods: PodChip[]
  hopKey: string
  pods?: boolean
}) {
  const { root, ref, pts, measure } = useAnchors()
  useEffect(() => {
    measure()
  }, [stored.length, apiPods.length, nodePods.length, measure])

  const part = (p: Part, label: ReactNode, sub?: ReactNode, extra = '') => {
    const on = active?.has(p) || glow?.includes(p)
    const picked = selected === p
    const Tag = onPick ? 'button' : 'div'
    return (
      <Tag
        ref={ref(p) as never}
        type={onPick ? 'button' : undefined}
        className={`cl-part ${extra}${on ? ' is-on' : ''}${picked ? ' is-picked' : ''}`}
        onClick={onPick ? () => onPick(p) : undefined}
        aria-pressed={onPick ? !!picked : undefined}
      >
        <span className="cl-part-name">{label}</span>
        {sub && <span className="cl-part-sub">{sub}</span>}
      </Tag>
    )
  }

  const beams = hops.map(([a, b]) => (pts[a] && pts[b] ? { a: edge(pts[a]!, pts[b]!), b: edge(pts[b]!, pts[a]!) } : null))

  return (
    <div className="cl-arch" ref={root}>
      <div className="cl-arch-you">{part('kubectl', 'kubectl', 'you', 'is-client')}</div>

      <section className="cl-arch-zone is-cp" aria-label="Control plane">
        <div className="cl-arch-zone-label">Control plane</div>
        <div className="cl-arch-cp">
          {part('scheduler', 'scheduler', 'kube-scheduler')}
          {part('cm', 'controllers', 'kube-controller-manager')}
          {part('ccm', 'cloud controllers', 'cloud-controller-manager', 'is-optional')}
          {part(
            'apiserver',
            'API server',
            <>
              kube-apiserver
              <span className="cl-api-pods">
                <AnimatePresence initial={false}>
                  {apiPods.map((p) => (
                    <motion.span
                      key={p.name}
                      className={`cl-mini-pod is-${p.state.toLowerCase()}`}
                      initial={{ opacity: 0, scale: 0.7 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.7 }}
                    >
                      {p.name.slice(-5)}
                      <span>{p.node ? `→ node-${p.node}` : 'no node'}</span>
                    </motion.span>
                  ))}
                </AnimatePresence>
              </span>
            </>,
            'is-api',
          )}
          {part(
            'etcd',
            'etcd',
            <span className="cl-etcd-keys">
              {stored.length ? (
                stored.map((k) => (
                  <motion.span key={k} layout="position" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
                    {k}
                  </motion.span>
                ))
              ) : (
                <span className="cl-dim">key-value store</span>
              )}
            </span>,
            'is-etcd',
          )}
        </div>
      </section>

      <div className="cl-arch-nodes">
        {([1, 2] as const).map((n) => (
          <section key={n} className="cl-arch-zone is-node" aria-label={`node-${n}`}>
            <div className="cl-arch-zone-label">node-{n}</div>
            <div className="cl-arch-node">
              {part(`kubelet${n}`, 'kubelet')}
              {part(`runtime${n}`, 'runtime', 'containerd')}
              {part(`proxy${n}`, 'kube-proxy', undefined, 'is-optional')}
              {pods && (
                <div className="cl-arch-pods">
                  <AnimatePresence initial={false}>
                    {nodePods
                      .filter((p) => p.node === n)
                      .map((p) => (
                        <motion.span key={p.name} className={`cl-mini-pod is-${p.state.toLowerCase()}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.7 }}>
                          {p.name.slice(-5)}
                          <span>{p.state}</span>
                        </motion.span>
                      ))}
                  </AnimatePresence>
                  {!nodePods.some((p) => p.node === n) && <span className="cl-dim">no pods</span>}
                </div>
              )}
            </div>
          </section>
        ))}
      </div>

      <svg className="cl-arch-beams" aria-hidden>
        <defs>
          <linearGradient id="cl-beam" x1="0" x2="1">
            <stop offset="0" stopColor="var(--cc-accent)" stopOpacity="0.15" />
            <stop offset="1" stopColor="var(--cc-accent)" stopOpacity="0.9" />
          </linearGradient>
        </defs>
        <AnimatePresence>
          {beams.map((bm, i) =>
            bm ? (
              <motion.g key={`${hopKey}-${i}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
                <motion.line
                  x1={bm.a.x}
                  y1={bm.a.y}
                  x2={bm.b.x}
                  y2={bm.b.y}
                  className="cl-beam"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.5, delay: i * 0.55, ease: 'easeOut' }}
                />
                <motion.circle
                  r={4.5}
                  className="cl-beam-dot"
                  initial={{ cx: bm.a.x, cy: bm.a.y, opacity: 0 }}
                  animate={{ cx: [bm.a.x, bm.b.x], cy: [bm.a.y, bm.b.y], opacity: [0, 1, 1, 0] }}
                  transition={{ duration: 0.75, delay: i * 0.55, ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.9 + (hops.length - 1) * 0.55 }}
                />
              </motion.g>
            ) : null,
          )}
        </AnimatePresence>
      </svg>
    </div>
  )
}

/** The parts of a cluster. Tap one to see what it does and where it runs. Lessons use it as <ClusterMap />. */
export function ClusterMap() {
  const [picked, setPicked] = useState<Part>('apiserver')
  const info = INFO[infoKey(picked)]
  return (
    <div className="dg cl cl-flow">
      <Diagram pods={false} hops={[]} hopKey="map" selected={picked} onPick={setPicked} stored={[]} apiPods={[]} nodePods={[]} />
      <div className="cl-info" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={info.name} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.18 }}>
            <div className="cl-info-head">
              <strong>{info.name}</strong>
              <span className={`cl-where${info.where.startsWith('Control') ? ' is-cp' : info.where.startsWith('Every') ? ' is-node' : ''}`}>{info.where}</span>
            </div>
            <p>{info.text}</p>
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

/**
 * Plays what happens after `kubectl apply`, one hop at a time, then what happens when a pod is deleted.
 * Lessons use it as <ClusterFlow />.
 */
export function ClusterFlow() {
  const [script, setScript] = useState<'apply' | 'heal'>('apply')
  const [i, setI] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const steps = script === 'apply' ? APPLY : HEAL
  const step = i >= 0 ? steps[i] : null
  const last = i === steps.length - 1

  useEffect(() => {
    if (!playing) return
    if (last) {
      setPlaying(false)
      return
    }
    const t = window.setTimeout(() => setI((n) => n + 1), i < 0 ? 50 : 3600)
    return () => clearTimeout(t)
  }, [playing, i, last])

  const active = new Set<Part>(step?.hops.flat() ?? [])
  const prev = script === 'heal' && i < 0 ? APPLY[APPLY.length - 1] : undefined
  const shown = step ?? prev

  const start = (s: 'apply' | 'heal') => {
    setScript(s)
    setI(-1)
    setPlaying(true)
  }

  return (
    <div className="dg cl cl-flow">
      <Diagram hops={step?.hops ?? []} hopKey={`${script}-${i}`} active={active} glow={step?.glow} stored={shown?.stored ?? []} apiPods={shown?.apiPods ?? []} nodePods={shown?.nodePods ?? []} />
      <div className="cl-steps" aria-label="Steps">
        {steps.map((_, n) => (
          <button key={n} type="button" className={`cl-step-dot${n === i ? ' is-on' : n < i ? ' is-done' : ''}`} aria-label={`Step ${n + 1}`} onClick={() => (setPlaying(false), setI(n))} />
        ))}
      </div>
      <div className="cl-info" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={`${script}-${i}`} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.2 }}>
            {step ? (
              <>
                <span className="cl-step-n">
                  {i + 1}/{steps.length}
                </span>
                {step.text}
              </>
            ) : (
              'Press play to follow a Deployment from kubectl to running containers.'
            )}
          </motion.p>
        </AnimatePresence>
      </div>
      <div className="dg-actions">
        {last && script === 'apply' ? (
          <button type="button" className="is-bad" onClick={() => start('heal')}>
            Delete a pod
          </button>
        ) : (
          <button type="button" onClick={() => (i < 0 && !playing ? start(script) : setPlaying(!playing))} disabled={last}>
            {playing ? 'Pause' : i < 0 ? (script === 'apply' ? 'Play kubectl apply' : 'Play') : 'Resume'}
          </button>
        )}
        <button type="button" disabled={i <= 0} onClick={() => (setPlaying(false), setI(i - 1))}>
          Back
        </button>
        <button type="button" disabled={last} onClick={() => (setPlaying(false), setI(i + 1))}>
          Step
        </button>
        <button type="button" className="is-quiet" onClick={() => (setPlaying(false), setScript('apply'), setI(-1))}>
          Reset
        </button>
      </div>
    </div>
  )
}
