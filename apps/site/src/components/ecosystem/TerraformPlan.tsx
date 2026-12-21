import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type Id = 'vpc' | 'cluster' | 'nodes' | 'addon'
type Action = 'create' | 'update' | 'replace' | 'destroy'

interface World {
  vpc: boolean
  cluster: { version: string } | null
  nodes: { size: number; type: string } | null
  addon: boolean
}
interface Config {
  version: string
  size: number
  type: string
  addon: boolean
}
interface Change {
  id: Id
  action: Action
  lines: string[]
}

const EMPTY: World = { vpc: false, cluster: null, nodes: null, addon: false }
const ORDER: Id[] = ['vpc', 'cluster', 'nodes', 'addon']
const ADDR: Record<Id, string> = {
  vpc: 'aws_vpc.main',
  cluster: 'aws_eks_cluster.shop',
  nodes: 'aws_eks_node_group.workers',
  addon: 'aws_eks_addon.ebs_csi',
}
const LABEL: Record<Id, string> = { vpc: 'VPC', cluster: 'EKS cluster', nodes: 'node group', addon: 'EBS CSI add-on' }
const SYMBOL: Record<Action, string> = { create: '+', update: '~', replace: '-/+', destroy: '-' }
const VERB: Record<Action, string> = {
  create: 'will be created',
  update: 'will be updated in-place',
  replace: 'must be replaced',
  destroy: 'will be destroyed',
}

/** What terraform plan proposes: the difference between the configuration and the refreshed real world. */
function plan(c: Config, real: World): Change[] {
  const out: Change[] = []
  if (!real.vpc) out.push({ id: 'vpc', action: 'create', lines: ['cidr_block = "10.0.0.0/16"'] })
  if (!real.cluster) out.push({ id: 'cluster', action: 'create', lines: [`version = "${c.version}"`] })
  else if (real.cluster.version !== c.version)
    out.push({ id: 'cluster', action: 'update', lines: [`version = "${real.cluster.version}" -> "${c.version}"`] })
  if (!real.nodes) out.push({ id: 'nodes', action: 'create', lines: [`instance_types = ["${c.type}"]`, `desired_size = ${c.size}`] })
  else if (real.nodes.type !== c.type)
    out.push({
      id: 'nodes',
      action: 'replace',
      lines: [`instance_types = ["${real.nodes.type}"] -> ["${c.type}"] # forces replacement`],
    })
  else if (real.nodes.size !== c.size) out.push({ id: 'nodes', action: 'update', lines: [`desired_size = ${real.nodes.size} -> ${c.size}`] })
  if (c.addon && !real.addon) out.push({ id: 'addon', action: 'create', lines: ['addon_name = "aws-ebs-csi-driver"'] })
  if (!c.addon && real.addon) out.push({ id: 'addon', action: 'destroy', lines: ['addon_name = "aws-ebs-csi-driver"'] })
  return out
}

function summary(changes: Change[]) {
  const add = changes.filter((c) => c.action === 'create' || c.action === 'replace').length
  const change = changes.filter((c) => c.action === 'update').length
  const destroy = changes.filter((c) => c.action === 'destroy' || c.action === 'replace').length
  return { add, change, destroy }
}

function applyOne(w: World, ch: Change, c: Config): World {
  switch (ch.id) {
    case 'vpc':
      return { ...w, vpc: true }
    case 'cluster':
      return { ...w, cluster: { version: c.version } }
    case 'nodes':
      return { ...w, nodes: { size: c.size, type: c.type } }
    case 'addon':
      return { ...w, addon: ch.action !== 'destroy' }
  }
}

type Term = { kind: 'plan' | 'apply'; changes: Change[]; drift: boolean; done: number; finished: boolean } | null

/**
 * Terraform's write, plan, apply loop over a small AWS setup: configuration, state, and the real
 * infrastructure, including drift from a change made outside Terraform. Lessons use it as <TerraformPlan />.
 */
export function TerraformPlan() {
  const [config, setConfig] = useState<Config>({ version: '1.35', size: 3, type: 'm7i.large', addon: true })
  const [real, setReal] = useState<World>(EMPTY)
  const [state, setState] = useState<World>(EMPTY)
  const [term, setTerm] = useState<Term>(null)
  const [working, setWorking] = useState<Id | null>(null)
  const cfgRef = useRef(config)
  cfgRef.current = config

  const running = term?.kind === 'apply' && !term.finished
  const drifted = JSON.stringify(real) !== JSON.stringify(state)

  const runPlan = (kind: 'plan' | 'apply') => {
    // Every plan starts by refreshing: reading the real objects and noting what changed outside Terraform.
    // A plan only compares; apply is what writes the refreshed state back.
    const changes = plan(config, real)
    if (kind === 'apply') setState(real)
    setTerm({ kind, changes, drift: drifted, done: 0, finished: kind === 'plan' || changes.length === 0 })
  }

  // Apply walks the changes in dependency order, one resource at a time.
  useEffect(() => {
    if (!term || term.kind !== 'apply' || term.finished) return
    const ch = term.changes[term.done]
    setWorking(ch.id)
    const t = window.setTimeout(() => {
      setReal((w) => applyOne(w, ch, cfgRef.current))
      setState((w) => applyOne(w, ch, cfgRef.current))
      setWorking(null)
      setTerm((tm) => tm && { ...tm, done: tm.done + 1, finished: tm.done + 1 >= tm.changes.length })
    }, 900)
    return () => window.clearTimeout(t)
  }, [term])

  const consoleEdit = () => real.nodes && setReal({ ...real, nodes: { ...real.nodes, size: 1 } })
  const reset = () => {
    setReal(EMPTY)
    setState(EMPTY)
    setTerm(null)
  }
  const set = (patch: Partial<Config>) => {
    setConfig({ ...config, ...patch })
    if (term && !running) setTerm(null)
  }

  const pending = plan(config, real)
  const pendingIds = new Set(pending.map((p) => p.id))
  const exists = (id: Id) => (id === 'vpc' ? real.vpc : id === 'cluster' ? !!real.cluster : id === 'nodes' ? !!real.nodes : real.addon)
  const s = term ? summary(term.changes) : null

  return (
    <div className="dg eco eco-tf">
      <div className="eco-tf-grid">
        <div className="eco-panel eco-tf-config">
          <div className="eco-caption">
            main.tf <span>what you want</span>
          </div>
          <div className="eco-tf-fields">
            <label className="dg-field">
              version
              <div className="dg-segment">
                {['1.35', '1.36'].map((v) => (
                  <button key={v} type="button" className={config.version === v ? 'is-on' : undefined} onClick={() => set({ version: v })} disabled={running}>
                    {v}
                  </button>
                ))}
              </div>
            </label>
            <label className="dg-field">
              desired_size
              <div className="dg-segment">
                {[2, 3, 5].map((n) => (
                  <button key={n} type="button" className={config.size === n ? 'is-on' : undefined} onClick={() => set({ size: n })} disabled={running}>
                    {n}
                  </button>
                ))}
              </div>
            </label>
            <label className="dg-field">
              instance_types
              <div className="dg-segment">
                {['m7i.large', 'm7i.xlarge'].map((v) => (
                  <button key={v} type="button" className={config.type === v ? 'is-on' : undefined} onClick={() => set({ type: v })} disabled={running}>
                    {v}
                  </button>
                ))}
              </div>
            </label>
            <label className="dg-field dg-check">
              <input type="checkbox" checked={config.addon} onChange={(e) => set({ addon: e.target.checked })} disabled={running} />
              aws_eks_addon.ebs_csi
            </label>
          </div>
        </div>

        <div className="eco-panel eco-tf-state">
          <div className="eco-caption">
            terraform.tfstate <span>what Terraform last saw</span>
          </div>
          <ul className="eco-tf-statelist">
            {ORDER.map((id) => {
              const st = id === 'vpc' ? state.vpc : id === 'cluster' ? state.cluster : id === 'nodes' ? state.nodes : state.addon
              if (!st) return null
              const detail =
                id === 'cluster' && state.cluster
                  ? `version ${state.cluster.version}`
                  : id === 'nodes' && state.nodes
                    ? `${state.nodes.size} × ${state.nodes.type}`
                    : id === 'addon'
                      ? 'status ACTIVE'
                      : 'id vpc-0a1f…'
              return (
                <motion.li key={id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  {ADDR[id]}
                  <small>{detail}</small>
                </motion.li>
              )
            })}
            {!state.vpc && !state.cluster && !state.nodes && !state.addon && <li className="eco-empty">empty: Terraform manages nothing yet</li>}
          </ul>
        </div>
      </div>

      <div className="eco-panel eco-tf-cloud">
        <div className="eco-caption">
          AWS account <span>what actually exists</span>
        </div>
        <div className="eco-tf-graph">
          {ORDER.map((id, i) => {
            const isWorking = working === id
            const action = term?.changes.find((c) => c.id === id)?.action
            const cls = isWorking ? `is-working act-${action}` : exists(id) ? 'is-real' : 'is-missing'
            return (
              <div key={id} className={`eco-tf-res-wrap${i === 3 ? ' is-branch' : ''}`}>
                <motion.div className={`eco-tf-res ${cls}${pendingIds.has(id) && !running ? ' is-pending' : ''}`} layout>
                  <div className="eco-tf-res-label">{LABEL[id]}</div>
                  <div className="eco-tf-res-addr">{ADDR[id]}</div>
                  {id === 'nodes' && real.nodes && (
                    <div className="eco-tf-nodes">
                      <AnimatePresence initial={false}>
                        {Array.from({ length: real.nodes.size }, (_, n) => (
                          <motion.i key={`${real.nodes!.type}-${n}`} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} />
                        ))}
                      </AnimatePresence>
                      <span>{real.nodes.type}</span>
                    </div>
                  )}
                  {id === 'cluster' && real.cluster && <div className="eco-tf-res-meta">Kubernetes {real.cluster.version}</div>}
                  {isWorking && <div className="eco-tf-res-meta">{action === 'destroy' ? 'destroying…' : action === 'replace' ? 'replacing…' : action === 'update' ? 'modifying…' : 'creating…'}</div>}
                </motion.div>
              </div>
            )
          })}
        </div>
        {drifted && !running && <div className="eco-tf-drift">Someone changed the node group outside Terraform. The state file doesn't know yet.</div>}
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => runPlan('plan')} disabled={running}>
          terraform plan
        </button>
        <button type="button" onClick={() => runPlan('apply')} disabled={running}>
          terraform apply
        </button>
        <button type="button" className="is-bad" onClick={consoleEdit} disabled={running || !real.nodes || real.nodes.size === 1}>
          Scale to 1 <small>in the AWS console</small>
        </button>
        <button type="button" className="is-quiet" onClick={reset} disabled={running}>
          Reset
        </button>
      </div>

      <div className="eco-term" aria-live="polite">
        {!term && <div className="eco-term-dim">$ _  Run a plan to see what Terraform would do.</div>}
        {term && (
          <>
            <div className="eco-term-cmd">$ terraform {term.kind}</div>
            {term.drift && <div className="eco-term-warn">Note: Objects have changed outside of Terraform</div>}
            {term.changes.length === 0 ? (
              <div className="eco-term-ok">No changes. Your infrastructure matches the configuration.</div>
            ) : (
              <>
                {term.changes.map((c, i) => (
                  <div key={c.id} className={`eco-term-change act-${c.action}${term.kind === 'apply' && i < term.done ? ' is-done' : ''}`}>
                    <div className="eco-term-dim">
                      # {ADDR[c.id]} {VERB[c.action]}
                    </div>
                    <div>
                      <b>{SYMBOL[c.action]}</b> resource "{ADDR[c.id].split('.')[0]}" "{ADDR[c.id].split('.')[1]}"
                    </div>
                    {c.lines.map((l) => (
                      <div key={l} className="eco-term-attr">
                        {l}
                      </div>
                    ))}
                  </div>
                ))}
                {s && (
                  <div className="eco-term-sum">
                    Plan: {s.add} to add, {s.change} to change, {s.destroy} to destroy.
                  </div>
                )}
                {term.kind === 'apply' && term.finished && (
                  <div className="eco-term-ok">
                    Apply complete! Resources: {s!.add} added, {s!.change} changed, {s!.destroy} destroyed.
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
