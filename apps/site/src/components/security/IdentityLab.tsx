import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

interface Ctx {
  podUser: number | null
  podGroup: number | null
  fsGroup: number | null
  nonRoot: boolean
  ctrUser: number | null
  readOnly: boolean
  dropAll: boolean
}

const unset = (v: number | null) => (v === null ? 'unset' : String(v))
const parse = (v: string) => (v === 'unset' ? null : Number(v))

/** A segmented control over optional ids, such as unset · 1000. */
function IdField({ label, value, options, onChange }: { label: string; value: number | null; options: (number | null)[]; onChange: (v: number | null) => void }) {
  return <Segment label={label} value={unset(value)} options={options.map(unset)} onChange={(v) => onChange(parse(v))} />
}

/** A segmented control over a boolean field. */
function BoolField({ label, value, onChange, on = 'true' }: { label: string; value: boolean; onChange: (v: boolean) => void; on?: string }) {
  const off = on === 'true' ? 'false' : 'unset'
  return <Segment label={label} value={value ? on : off} options={[off, on]} onChange={(v) => onChange(v === on)} />
}
const name = (id: number) => (id === 0 ? '0(root)' : String(id))

/**
 * A busybox pod whose securityContext you edit at the pod and container level. The terminal shows what the process
 * really runs as, and what it can and can't do. Lessons use it as <IdentityLab />.
 */
export function IdentityLab() {
  const [c, setC] = useState<Ctx>({ podUser: 1000, podGroup: 3000, fsGroup: 2000, nonRoot: false, ctrUser: null, readOnly: false, dropAll: false })
  const set = <K extends keyof Ctx>(k: K) => (v: Ctx[K]) => setC((s) => ({ ...s, [k]: v }))

  const uid = c.ctrUser ?? c.podUser ?? 0
  const uidFrom = c.ctrUser !== null ? 'container' : c.podUser !== null ? 'pod' : 'image'
  const gid = c.podGroup ?? 0
  const groups = [...new Set([gid, ...(uid === 0 ? [10] : []), ...(c.fsGroup !== null ? [c.fsGroup] : [])])].sort((a, b) => a - b)
  const root = uid === 0
  const blocked = c.nonRoot && root
  const fileGroup = c.fsGroup ?? gid
  const capEff = root && !c.dropAll ? '00000000a80425fb' : '0000000000000000'

  const rows: [string, string, string][] = [
    ['user', name(uid), uidFrom === 'image' ? 'image default' : `${uidFrom} runAsUser`],
    ['primary group', name(gid), c.podGroup !== null ? 'pod runAsGroup' : 'default'],
    ['volume group', c.fsGroup !== null ? String(c.fsGroup) : 'none', c.fsGroup !== null ? 'pod fsGroup' : 'fsGroup unset'],
    ['root filesystem', c.readOnly ? 'read-only' : 'writable', 'container'],
    ['capabilities', root ? (c.dropAll ? 'none' : 'runtime default set') : 'none (not root)', c.dropAll ? 'container drop ALL' : 'runtime default'],
  ]

  const term: { cmd: string; out: string; bad?: boolean }[] = blocked
    ? []
    : [
        { cmd: 'id', out: `uid=${uid === 0 ? '0(root)' : uid} gid=${name(gid)} groups=${groups.map((g) => (g === 0 ? '0(root)' : g === 10 ? '10(wheel)' : g)).join(',')}` },
        { cmd: 'touch /data/demo/out && ls -n /data/demo/out', out: `-rw-r--r--    1 ${uid}  ${fileGroup}  0 Dec 21 10:00 /data/demo/out` },
        { cmd: 'touch /tmp/scratch', out: c.readOnly ? 'touch: /tmp/scratch: Read-only file system' : '', bad: c.readOnly },
        { cmd: 'grep CapEff /proc/self/status', out: `CapEff:\t${capEff}` },
        { cmd: 'chown 0 /data/demo/out', out: root && !c.dropAll ? '' : 'chown: /data/demo/out: Operation not permitted', bad: !(root && !c.dropAll) },
      ]
  const key = JSON.stringify(c)

  return (
    <div className="dg sx il">
      <div className="il-controls">
        <div className="sx-panel il-scope">
          <div className="sx-caption">
            spec.securityContext <span>pod: every container</span>
          </div>
          <IdField label="runAsUser" value={c.podUser} options={[null, 1000]} onChange={set('podUser')} />
          <IdField label="runAsGroup" value={c.podGroup} options={[null, 3000]} onChange={set('podGroup')} />
          <IdField label="fsGroup" value={c.fsGroup} options={[null, 2000]} onChange={set('fsGroup')} />
          <BoolField label="runAsNonRoot" value={c.nonRoot} onChange={set('nonRoot')} />
        </div>
        <div className="sx-panel il-scope is-ctr">
          <div className="sx-caption">
            containers[0].securityContext <span>overrides the pod</span>
          </div>
          <IdField label="runAsUser" value={c.ctrUser} options={[null, 0, 2000]} onChange={set('ctrUser')} />
          <BoolField label="readOnlyRootFilesystem" value={c.readOnly} onChange={set('readOnly')} />
          <BoolField label="capabilities.drop" value={c.dropAll} onChange={set('dropAll')} on="[ALL]" />
        </div>
      </div>

      <dl className="il-effective" key={`eff-${key}`}>
        {rows.map(([k, v, from], n) => (
          <motion.div key={k} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }} transition={{ delay: n * 0.05 }}>
            <dt>{k}</dt>
            <dd>
              <b>{v}</b>
              <small>{from}</small>
            </dd>
          </motion.div>
        ))}
      </dl>

      <ol className="sx-term" key={`term-${key}`} aria-live="polite">
        {blocked ? (
          <>
            <li className="is-muted">$ kubectl get pod demo</li>
            <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              demo   0/1   CreateContainerConfigError
            </motion.li>
            <motion.li className="is-bad" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }}>
              {uidFrom === 'image' ? 'Error: container has runAsNonRoot and image will run as root' : "Error: container's runAsUser breaks non-root policy"}
            </motion.li>
          </>
        ) : (
          term.map((t, n) => (
            <motion.li key={n} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: n * 0.15 }}>
              <span className="is-muted">$ {t.cmd}</span>
              {t.out && <span className={t.bad ? 'is-bad' : undefined}>{t.out}</span>}
            </motion.li>
          ))
        )}
      </ol>
    </div>
  )
}
