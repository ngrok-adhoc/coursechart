import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type NodeName = 'node-1' | 'node-2' | 'node-3'
type Owner = 'Deployment' | 'DaemonSet' | 'none'

interface Pod {
  id: string
  name: string
  ns: string
  node: NodeName
  owner: Owner
  state: 'Running' | 'Terminating' | 'ContainerCreating'
}

interface Line {
  id: number
  text: string
  kind: 'cmd' | 'out' | 'err' | 'warn' | 'note'
}

const NODES: NodeName[] = ['node-1', 'node-2', 'node-3']
const MIN_AVAILABLE = 2

const START: Pod[] = [
  { id: 'web-a', name: 'web-a', ns: 'default', node: 'node-1', owner: 'Deployment', state: 'Running' },
  { id: 'web-b', name: 'web-b', ns: 'default', node: 'node-1', owner: 'Deployment', state: 'Running' },
  { id: 'debug', name: 'debug', ns: 'default', node: 'node-1', owner: 'none', state: 'Running' },
  { id: 'log-1', name: 'log-agent-1', ns: 'kube-system', node: 'node-1', owner: 'DaemonSet', state: 'Running' },
  { id: 'web-c', name: 'web-c', ns: 'default', node: 'node-2', owner: 'Deployment', state: 'Running' },
  { id: 'log-2', name: 'log-agent-2', ns: 'kube-system', node: 'node-2', owner: 'DaemonSet', state: 'Running' },
  { id: 'log-3', name: 'log-agent-3', ns: 'kube-system', node: 'node-3', owner: 'DaemonSet', state: 'Running' },
]

const LETTERS = 'defghijklmnopqrstuvwxyz'

/**
 * Three nodes, a web Deployment with a PodDisruptionBudget, a DaemonSet and a bare pod. Cordon node-1, then drain it
 * with or without --ignore-daemonsets and --force, and watch evictions wait for the budget.
 */
export function DrainPlayground() {
  const [pods, setPods] = useState(START)
  const [cordoned, setCordoned] = useState(false)
  const [ignoreDs, setIgnoreDs] = useState(true)
  const [force, setForce] = useState(false)
  const [pdb, setPdb] = useState(true)
  const [replicas, setReplicas] = useState(3)
  const [busy, setBusy] = useState(false)
  const [lines, setLines] = useState<Line[]>([{ id: 0, text: '# node-1 needs a kernel upgrade. Move its pods off first.', kind: 'note' }])
  const podsRef = useRef(pods)
  podsRef.current = pods
  const cordonRef = useRef(cordoned)
  cordonRef.current = cordoned
  const timers = useRef<number[]>([])
  const gen = useRef(0)
  const seq = useRef(1)
  const letter = useRef(0)
  const term = useRef<HTMLOListElement>(null)

  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  useEffect(() => {
    const el = term.current
    if (el) el.scrollTop = el.scrollHeight
  }, [lines])

  const out = (text: string, kind: Line['kind'] = 'out') => setLines((l) => [...l, { id: seq.current++, text, kind }].slice(-40))
  const sleep = (ms: number) => new Promise<void>((resolve) => timers.current.push(window.setTimeout(resolve, ms)))

  const webAvailable = (list = podsRef.current) => list.filter((p) => p.owner === 'Deployment' && p.state === 'Running').length

  /** The least busy node that accepts new pods, as the scheduler would roughly pick. */
  const place = (list: Pod[]): NodeName => {
    const open = NODES.filter((n) => n !== 'node-1' || !cordonRef.current)
    const load = (n: NodeName) => list.filter((p) => p.node === n && p.owner !== 'DaemonSet' && p.state !== 'Terminating').length
    return open.reduce((best, n) => (load(n) < load(best) ? n : best))
  }

  const createReplacement = async (why: string, alive: () => boolean) => {
    const name = `web-${LETTERS[letter.current++ % LETTERS.length]}`
    const node = place(podsRef.current)
    const pod: Pod = { id: `${name}-${seq.current}`, name, ns: 'default', node, owner: 'Deployment', state: 'ContainerCreating' }
    setPods((list) => [...list, pod])
    podsRef.current = [...podsRef.current, pod]
    out(`# ${why}: the ReplicaSet creates ${name}, and the scheduler puts it on ${node}${cordonRef.current ? ' (node-1 is unschedulable)' : ''}`, 'note')
    await sleep(2200)
    if (!alive()) return
    setPods((list) => list.map((p) => (p.id === pod.id ? { ...p, state: 'Running' } : p)))
    podsRef.current = podsRef.current.map((p) => (p.id === pod.id ? { ...p, state: 'Running' } : p))
  }

  const cordon = () => {
    if (cordoned) return
    setCordoned(true)
    cordonRef.current = true
    out('kubectl cordon node-1', 'cmd')
    out('node/node-1 cordoned')
  }

  const uncordon = () => {
    out('kubectl uncordon node-1', 'cmd')
    if (!cordoned) {
      out('node/node-1 already uncordoned')
      return
    }
    setCordoned(false)
    cordonRef.current = false
    out('node/node-1 uncordoned')
    out('# pods that moved away stay where they are. New pods can land on node-1 again.', 'note')
  }

  const scale = () => {
    const my = gen.current
    out(`kubectl scale deployment web --replicas=${replicas + 1}`, 'cmd')
    out(`deployment.apps/web scaled`)
    setReplicas(replicas + 1)
    void createReplacement('scaled up', () => gen.current === my)
  }

  const drain = async () => {
    const my = ++gen.current
    const alive = () => gen.current === my
    setBusy(true)
    out(`kubectl drain node-1${ignoreDs ? ' --ignore-daemonsets' : ''}${force ? ' --force' : ''}`, 'cmd')
    if (!cordonRef.current) {
      setCordoned(true)
      cordonRef.current = true
      out('node/node-1 cordoned')
    } else {
      out('node/node-1 already cordoned')
    }
    await sleep(500)
    if (!alive()) return

    const on = podsRef.current.filter((p) => p.node === 'node-1' && p.state !== 'Terminating')
    const ds = on.filter((p) => p.owner === 'DaemonSet')
    const bare = on.filter((p) => p.owner === 'none')
    const errors: string[] = []
    if (ds.length && !ignoreDs) errors.push(`cannot delete DaemonSet-managed Pods (use --ignore-daemonsets to ignore): ${ds.map((p) => `${p.ns}/${p.name}`).join(', ')}`)
    if (bare.length && !force) errors.push(`cannot delete Pods that declare no controller (use --force to override): ${bare.map((p) => `${p.ns}/${p.name}`).join(', ')}`)
    if (errors.length) {
      const joined = errors.length > 1 ? `[${errors.join(', ')}]` : errors[0]
      out(`error: unable to drain node "node-1" due to error: ${joined}, continuing command...`, 'err')
      out('There are pending nodes to be drained:', 'err')
      out(' node-1', 'err')
      out('# drain stopped before evicting anything, but node-1 stays cordoned.', 'note')
      setBusy(false)
      return
    }
    if (ds.length) out(`Warning: ignoring DaemonSet-managed Pods: ${ds.map((p) => `${p.ns}/${p.name}`).join(', ')}`, 'warn')
    if (bare.length) out(`Warning: deleting Pods that declare no controller: ${bare.map((p) => `${p.ns}/${p.name}`).join(', ')}`, 'warn')

    let pending = on.filter((p) => p.owner !== 'DaemonSet')
    const finishing: Promise<void>[] = []
    while (pending.length) {
      const blocked: Pod[] = []
      for (const p of pending) {
        out(`evicting pod ${p.ns}/${p.name}`)
        if (p.owner === 'Deployment' && pdb && webAvailable() - 1 < MIN_AVAILABLE) {
          blocked.push(p)
          out(`error when evicting pods/"${p.name}" -n "${p.ns}" (will retry after 5s): Cannot evict pod as it would violate the pod's disruption budget.`, 'err')
          continue
        }
        setPods((list) => list.map((x) => (x.id === p.id ? { ...x, state: 'Terminating' } : x)))
        podsRef.current = podsRef.current.map((x) => (x.id === p.id ? { ...x, state: 'Terminating' } : x))
        finishing.push(
          (async () => {
            if (p.owner === 'Deployment') void createReplacement(`${p.name} is terminating`, alive)
            await sleep(1300)
            if (!alive()) return
            setPods((list) => list.filter((x) => x.id !== p.id))
            podsRef.current = podsRef.current.filter((x) => x.id !== p.id)
            out(`pod/${p.name} evicted`, 'out')
            if (p.owner === 'none') out(`# nothing recreates ${p.name}: it had no controller, so it's gone for good.`, 'note')
          })(),
        )
      }
      pending = blocked
      if (pending.length) {
        await sleep(2600)
        if (!alive()) return
      }
    }
    await Promise.all(finishing)
    if (!alive()) return
    out('node/node-1 drained')
    out('# safe to reboot node-1. Run kubectl uncordon node-1 when it is back.', 'note')
    setBusy(false)
  }

  const reset = () => {
    gen.current++
    timers.current.forEach(clearTimeout)
    timers.current = []
    letter.current = 0
    setPods(START)
    podsRef.current = START
    setCordoned(false)
    cordonRef.current = false
    setReplicas(3)
    setBusy(false)
    setLines([{ id: seq.current++, text: '# back to the start.', kind: 'note' }])
  }

  const available = webAvailable(pods)
  const drained = !pods.some((p) => p.node === 'node-1' && p.owner !== 'DaemonSet')

  return (
    <div className="dg cl cl-drain">
      <div className="cl-drain-opts">
        <span className="cl-row-label">drain flags</span>
        <span className="cl-toggles">
          <button type="button" aria-pressed={ignoreDs} className={`cl-toggle cl-flag${ignoreDs ? ' is-on' : ''}`} disabled={busy} onClick={() => setIgnoreDs(!ignoreDs)}>
            --ignore-daemonsets
          </button>
          <button type="button" aria-pressed={force} className={`cl-toggle cl-flag${force ? ' is-on' : ''}`} disabled={busy} onClick={() => setForce(!force)}>
            --force
          </button>
          <button type="button" aria-pressed={pdb} className={`cl-toggle cl-flag is-pdb${pdb ? ' is-on' : ''}`} disabled={busy} onClick={() => setPdb(!pdb)}>
            PDB minAvailable: {MIN_AVAILABLE}
          </button>
        </span>
      </div>

      <LayoutGroup>
        <div className="cl-nodes cl-nodes-3">
          {NODES.map((n) => {
            const off = n === 'node-1' && cordoned
            return (
              <div key={n} className={`cl-node cl-drain-node${off ? ' is-cordoned' : ''}`}>
                <div className="cl-node-head">
                  <span>{n}</span>
                  <span className={off ? 'cl-warn-text' : 'cl-good-text'}>{off ? 'Ready,SchedulingDisabled' : 'Ready'}</span>
                </div>
                <AnimatePresence>
                  {off && (
                    <motion.span className="cl-taint is-on cl-taint-static" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                      <span className="cl-taint-mark" aria-hidden />
                      <span className="cl-taint-text">
                        node.kubernetes.io/
                        <wbr />
                        unschedulable
                        <small>NoSchedule</small>
                      </span>
                    </motion.span>
                  )}
                </AnimatePresence>
                <div className="cl-node-pods">
                  <AnimatePresence mode="popLayout">
                    {pods
                      .filter((p) => p.node === n)
                      .map((p) => (
                        <motion.span
                          key={p.id}
                          layout
                          className={`cl-pod is-placed is-${p.owner.toLowerCase()} is-${p.state.toLowerCase()}`}
                          title={`${p.name} · ${p.owner === 'none' ? 'no controller' : p.owner} · ${p.state}`}
                          initial={{ opacity: 0, scale: 0.6 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.5, filter: 'blur(3px)' }}
                          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                        >
                          {p.name}
                        </motion.span>
                      ))}
                  </AnimatePresence>
                </div>
              </div>
            )
          })}
        </div>
      </LayoutGroup>

      <div className="cl-legend" aria-hidden>
        <span className="cl-pod is-placed is-deployment">web</span> Deployment
        <span className="cl-pod is-placed is-daemonset">log-agent</span> DaemonSet
        <span className="cl-pod is-placed is-none">debug</span> no controller
      </div>

      <div className={`cl-avail${available < MIN_AVAILABLE ? ' is-bad' : available < replicas ? ' is-warn' : ''}`}>
        <span className="cl-row-label">web pods serving</span>
        <span className="cl-avail-pips" aria-label={`${available} of ${replicas} web pods serving`}>
          {Array.from({ length: Math.max(replicas, available) }, (_, i) => (
            <span key={i} className={i < available ? 'is-on' : undefined} />
          ))}
        </span>
        <span className="cl-avail-n">
          {available}/{replicas}
        </span>
      </div>

      <div className="dg-actions">
        <button type="button" disabled={busy || cordoned} onClick={cordon}>
          Cordon <small>node-1</small>
        </button>
        <button type="button" className="is-bad" disabled={busy || (cordoned && drained)} onClick={drain}>
          Drain <small>node-1</small>
        </button>
        <button type="button" disabled={busy || !cordoned} onClick={uncordon}>
          Uncordon
        </button>
        <button type="button" disabled={busy || replicas >= 6} onClick={scale}>
          Scale web <small>+1</small>
        </button>
        <button type="button" className="is-quiet" onClick={reset}>
          Reset
        </button>
      </div>

      <ol className="cl-term" ref={term} aria-live="polite">
        {lines.map((l) => (
          <li key={l.id} className={`is-${l.kind}`}>
            {l.kind === 'cmd' && <span className="cl-term-prompt">$ </span>}
            {l.text}
          </li>
        ))}
      </ol>
    </div>
  )
}
