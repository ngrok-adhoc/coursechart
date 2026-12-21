import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type User = 'root' | '1000'
type Group = 'unset' | '2000'
type Vol = 'disk' | 'emptyDir' | 'configMap'

interface Line {
  text: string
  tone?: 'prompt' | 'good' | 'bad' | 'muted'
}

/** What `id`, `ls -ld` and `touch` print inside the container for these settings. */
function session(user: User, group: Group, vol: Vol, readOnly: boolean): Line[] {
  const fs = group === '2000'
  const uid = user === 'root' ? 'uid=0(root) gid=0(root)' : 'uid=1000 gid=3000'
  const groups = [user === 'root' ? '0(root)' : '3000', ...(fs ? ['2000'] : [])]
  const lines: Line[] = [{ text: '$ id', tone: 'prompt' }, { text: `${uid} groups=${groups.join(',')}` }, { text: '$ ls -ld /data', tone: 'prompt' }]

  // Mode and owner of the mount's top directory. Kubelet adds group rw and the setgid bit when it applies fsGroup.
  let mode = vol === 'disk' ? 'drwxr-xr-x' : 'drwxrwxrwx'
  if (fs) mode = vol === 'disk' ? 'drwxrwsr-x' : 'drwxrwsrwx'
  lines.push({ text: `${mode} 3 root ${fs ? '2000' : 'root'} 4096 /data` })
  lines.push({ text: '$ touch /data/hello', tone: 'prompt' })

  if (vol === 'configMap' || readOnly) {
    lines.push({ text: 'touch: /data/hello: Read-only file system', tone: 'bad' })
    return lines
  }
  const canWrite = user === 'root' || vol === 'emptyDir' || fs
  if (!canWrite) {
    lines.push({ text: 'touch: /data/hello: Permission denied', tone: 'bad' })
    return lines
  }
  lines.push({ text: '$ ls -ln /data/hello', tone: 'prompt' })
  const owner = user === 'root' ? '0' : '1000'
  const grp = fs ? '2000' : user === 'root' ? '0' : '3000'
  lines.push({ text: `-rw-r--r-- 1 ${owner} ${grp} 0 /data/hello`, tone: 'good' })
  return lines
}

function why(user: User, group: Group, vol: Vol, readOnly: boolean) {
  if (vol === 'configMap') return 'ConfigMap and Secret volumes are always mounted read-only, whoever you run as.'
  if (readOnly) return 'readOnly: true on the volumeMount makes this mount read-only for this container. Other containers can still mount it read-write.'
  if (user === 'root') return 'Root can write anywhere, which is exactly why you shouldn\'t run as root. Switch to user 1000.'
  if (vol === 'emptyDir') return 'emptyDir is world-writable by default, so any user can write to it.'
  if (group === 'unset') return 'A fresh disk is owned by root with mode 755. User 1000 is not root and not in group root, so it can only read.'
  return 'The kubelet gave the volume to group 2000, made it group-writable, and set the setgid bit so new files inherit group 2000. The process is in group 2000, so it can write.'
}

/**
 * A container's view of a volume for a few securityContext settings: its id, the mount's owner and mode, and whether a
 * write works. Lessons use it as <VolumePermissions />.
 */
export function VolumePermissions() {
  const [user, setUser] = useState<User>('1000')
  const [group, setGroup] = useState<Group>('unset')
  const [vol, setVol] = useState<Vol>('disk')
  const [readOnly, setReadOnly] = useState(false)
  const lines = session(user, group, vol, readOnly)
  const key = `${user}-${group}-${vol}-${readOnly}`

  return (
    <div className="dg sto">
      <div className="dg-controls">
        <Segment label="runAsUser" value={user} options={['root', '1000'] as const} format={(u) => (u === 'root' ? '0 (root)' : '1000')} onChange={setUser} />
        <Segment label="fsGroup" value={group} options={['unset', '2000'] as const} onChange={setGroup} />
      </div>
      <div className="dg-controls">
        <Segment label="volume" value={vol} options={['disk', 'emptyDir', 'configMap'] as const} format={(v) => (v === 'disk' ? 'new disk (PVC)' : v)} onChange={setVol} />
        <label className="dg-field dg-check">
          <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} />
          readOnly mount
        </label>
      </div>

      <div className="sto-perm">
        <pre className="sto-yaml" aria-label="Pod securityContext">
          <span className="sto-y-key">securityContext</span>:{'\n'}
          {user === 'root' ? (
            <>
              {'  '}
              <span className="sto-y-key">runAsUser</span>: <span className="sto-y-val">0</span>
              {'\n'}
            </>
          ) : (
            <>
              {'  '}
              <span className="sto-y-key">runAsUser</span>: <span className="sto-y-val">1000</span>
              {'\n  '}
              <span className="sto-y-key">runAsGroup</span>: <span className="sto-y-val">3000</span>
              {'\n'}
            </>
          )}
          {group === '2000' && (
            <>
              {'  '}
              <span className="sto-y-key">fsGroup</span>: <span className="sto-y-val">2000</span>
              {'\n'}
            </>
          )}
          <span className="sto-y-key">volumeMounts</span>:{'\n'}
          {'  - '}
          <span className="sto-y-key">mountPath</span>: <span className="sto-y-val">/data</span>
          {readOnly && (
            <>
              {'\n    '}
              <span className="sto-y-key">readOnly</span>: <span className="sto-y-val">true</span>
            </>
          )}
        </pre>

        <div className="sto-term" aria-live="polite">
          {lines.map((l, i) => (
            <motion.div
              key={`${key}-${i}`}
              className={l.tone ? `is-${l.tone}` : undefined}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: i * 0.07, duration: 0.2 }}
            >
              {l.text}
            </motion.div>
          ))}
        </div>
      </div>

      <p className="dg-note">{why(user, group, vol, readOnly)}</p>
    </div>
  )
}
