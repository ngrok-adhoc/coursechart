import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { YamlView } from './YamlView'

type Effect = 'NoSchedule' | 'PreferNoSchedule' | 'NoExecute'

interface Taint {
  key: string
  value: string
  effect: Effect
}

interface Toleration {
  on: boolean
  key: string
  operator: 'Equal' | 'Exists'
  value: string
  effect: '' | Effect
  seconds: '' | '60' | '3600'
}

const TAINTS: Taint[] = [
  { key: 'gpu', value: 'true', effect: 'NoSchedule' },
  { key: 'team', value: 'ml', effect: 'PreferNoSchedule' },
  { key: 'maintenance', value: 'planned', effect: 'NoExecute' },
]

const START: Toleration[] = [
  { on: true, key: 'gpu', operator: 'Equal', value: 'true', effect: 'NoSchedule', seconds: '' },
  { on: false, key: 'maintenance', operator: 'Exists', value: '', effect: 'NoExecute', seconds: '3600' },
]

/** Why a toleration doesn't match a taint, or null when it does. Follows the rules on the Taints and Tolerations page. */
function mismatch(t: Toleration, taint: Taint): string | null {
  if (t.effect && t.effect !== taint.effect) return 'effect differs'
  if (!t.key) return null
  if (t.key !== taint.key) return 'key differs'
  if (t.operator === 'Equal' && t.value !== taint.value) return 'value differs'
  return null
}

function tolerationYaml(list: Toleration[]) {
  const on = list.filter((t) => t.on)
  if (!on.length) return 'spec:\n  # no tolerations'
  const lines = ['spec:', '  tolerations:']
  for (const t of on) {
    const first = t.key ? `    - key: ${t.key}` : `    - operator: Exists`
    lines.push(first)
    if (t.key) lines.push(`      operator: ${t.operator}`)
    if (t.key && t.operator === 'Equal') lines.push(`      value: "${t.value}"`)
    if (t.effect) lines.push(`      effect: ${t.effect}`)
    else lines.push('      # no effect: matches every effect')
    if (t.seconds && t.effect === 'NoExecute') lines.push(`      tolerationSeconds: ${t.seconds}`)
  }
  return lines.join('\n')
}

/**
 * A node with three taints and a pod with two tolerations. Edit either side and see which taints are tolerated,
 * whether a new pod can schedule, and what happens to a pod that is already running there.
 */
export function TolerationMatcher() {
  const [taintOn, setTaintOn] = useState([true, true, false])
  const [tols, setTols] = useState(START)

  const edit = (i: number, patch: Partial<Toleration>) =>
    setTols((list) =>
      list.map((t, j) => {
        if (j !== i) return t
        const next = { ...t, ...patch }
        if (!next.key) next.operator = 'Exists'
        if (next.operator === 'Exists') next.value = ''
        else if (!next.value) next.value = TAINTS.find((x) => x.key === next.key)?.value ?? 'true'
        return next
      }),
    )

  const rows = TAINTS.map((taint, i) => {
    const checks = tols.map((t) => (t.on ? mismatch(t, taint) : 'off'))
    const by = checks.findIndex((c) => c === null)
    return { taint, on: taintOn[i], by, checks }
  })
  const left = rows.filter((r) => r.on && r.by < 0)
  const blocks = left.some((r) => r.taint.effect === 'NoSchedule' || r.taint.effect === 'NoExecute')
  const avoid = left.some((r) => r.taint.effect === 'PreferNoSchedule')
  const evictNow = left.some((r) => r.taint.effect === 'NoExecute')
  const exec = rows.find((r) => r.on && r.taint.effect === 'NoExecute' && r.by >= 0)
  // tolerationSeconds only counts on a toleration whose effect is NoExecute; otherwise it's ignored.
  const execSeconds = exec && tols[exec.by].effect === 'NoExecute' ? tols[exec.by].seconds : ''

  const schedule = blocks
    ? { tone: 'bad', title: "Won't schedule here", text: `An untolerated ${left.find((r) => r.taint.effect !== 'PreferNoSchedule')!.taint.effect} taint filters this node out.` }
    : avoid
      ? { tone: 'warn', title: 'Scheduler tries to avoid it', text: 'Only a PreferNoSchedule taint is left, so this node scores lower but stays possible.' }
      : { tone: 'good', title: 'Can schedule here', text: left.length ? '' : 'Every taint that is on is tolerated, or there are none.' }
  const running = evictNow
    ? { tone: 'bad', title: 'Evicted right away', text: 'An untolerated NoExecute taint removes pods that are already running.' }
    : exec && execSeconds
      ? { tone: 'warn', title: `Evicted after ${execSeconds}s`, text: 'The NoExecute taint is tolerated with tolerationSeconds, so the pod stays that long.' }
      : { tone: 'good', title: 'Keeps running', text: 'NoSchedule and PreferNoSchedule never touch pods that are already there.' }

  return (
    <div className="dg cl cl-match">
      <div className="cl-match-grid">
        <section className="cl-panel" aria-label="Node taints">
          <div className="cl-panel-head">
            <span>node-2 · taints</span>
            <span className="cl-dim">tap to toggle</span>
          </div>
          <ul className="cl-taint-rows">
            {rows.map((r, i) => (
              <li key={r.taint.key} className={!r.on ? 'is-off' : r.by >= 0 ? 'is-ok' : 'is-left'}>
                <button
                  type="button"
                  aria-pressed={r.on}
                  className={`cl-taint is-${r.taint.effect.toLowerCase()}${r.on ? ' is-on' : ''}`}
                  onClick={() => setTaintOn((list) => list.map((v, j) => (j === i ? !v : v)))}
                >
                  <span className="cl-taint-mark" aria-hidden />
                  <span className="cl-taint-text">
                    {r.taint.key}={r.taint.value}
                    <small>{r.taint.effect}</small>
                  </span>
                </button>
                <span className="cl-taint-why">
                  {!r.on
                    ? 'off'
                    : r.by >= 0
                      ? `✓ tolerated by #${r.by + 1}`
                      : r.checks
                          .map((c, j) => (c === 'off' ? null : `#${j + 1} ${c}`))
                          .filter(Boolean)
                          .join(' · ') || '✕ no tolerations'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="cl-panel" aria-label="Pod tolerations">
          <div className="cl-panel-head">
            <span>pod · tolerations</span>
          </div>
          <div className="cl-tols">
            {tols.map((t, i) => (
              <fieldset key={i} className={`cl-tol${t.on ? '' : ' is-off'}`}>
                <legend>
                  <label className="cl-tol-on">
                    <input type="checkbox" checked={t.on} onChange={(e) => edit(i, { on: e.target.checked })} />
                    <span>#{i + 1}</span>
                  </label>
                </legend>
                <label>
                  <span className="cl-row-label">key</span>
                  <select value={t.key} disabled={!t.on} onChange={(e) => edit(i, { key: e.target.value })}>
                    {TAINTS.map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.key}
                      </option>
                    ))}
                    <option value="">(empty: any key)</option>
                  </select>
                </label>
                <label>
                  <span className="cl-row-label">operator</span>
                  <select value={t.operator} disabled={!t.on || !t.key} onChange={(e) => edit(i, { operator: e.target.value as Toleration['operator'] })}>
                    <option>Equal</option>
                    <option>Exists</option>
                  </select>
                </label>
                <label>
                  <span className="cl-row-label">value</span>
                  <select value={t.value} disabled={!t.on || t.operator === 'Exists'} onChange={(e) => edit(i, { value: e.target.value })}>
                    {t.operator === 'Exists' && <option value="">(none)</option>}
                    {['true', 'ml', 'planned', 'other'].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="cl-row-label">effect</span>
                  <select value={t.effect} disabled={!t.on} onChange={(e) => edit(i, { effect: e.target.value as Toleration['effect'] })}>
                    <option>NoSchedule</option>
                    <option>PreferNoSchedule</option>
                    <option>NoExecute</option>
                    <option value="">(empty: any effect)</option>
                  </select>
                </label>
                {t.effect === 'NoExecute' && (
                  <label>
                    <span className="cl-row-label">tolerationSeconds</span>
                    <select value={t.seconds} disabled={!t.on} onChange={(e) => edit(i, { seconds: e.target.value as Toleration['seconds'] })}>
                      <option value="">unset (forever)</option>
                      <option>60</option>
                      <option>3600</option>
                    </select>
                  </label>
                )}
              </fieldset>
            ))}
          </div>
        </section>
      </div>

      <div className="cl-outcomes">
        {[
          { label: 'A new pod', ...schedule },
          { label: 'A pod already running there', ...running },
        ].map((o) => (
          <div key={o.label} className={`cl-outcome is-${o.tone}`}>
            <span className="cl-caption">{o.label}</span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={o.title} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
                <strong>{o.title}</strong>
                {o.text && <p>{o.text}</p>}
              </motion.div>
            </AnimatePresence>
          </div>
        ))}
      </div>

      <YamlView title="pod tolerations" source={tolerationYaml(tols)} />
    </div>
  )
}
