import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'

type Status = 'pending-install' | 'pending-upgrade' | 'pending-rollback' | 'deployed' | 'superseded' | 'failed'

interface Revision {
  n: number
  status: Status
  tag: string
  replicas: number
  description: string
}

interface State {
  revisions: Revision[]
  /** What the Deployment in the cluster runs right now. */
  live: { tag: string; replicas: number; healthy: boolean } | null
  busy: boolean
}

const BAD_TAG = '1.5.0-typo'
const initial: State = { revisions: [], live: null, busy: false }

function nextTag(tag: string) {
  const [a, b, c] = tag.split('.').map(Number)
  return `${a}.${b}.${c + 1}`
}

/**
 * A Helm release's revision history: install, upgrade, a failed upgrade, rollback and uninstall,
 * with the release Secrets Helm keeps in the namespace. Lessons use it as <HelmHistory />.
 */
export function HelmHistory() {
  const [s, setS] = useState<State>(initial)
  const deployed = s.revisions.find((r) => r.status === 'deployed')
  const exists = s.revisions.length > 0
  // Offer the newest good revision that differs from what's running, as in helm rollback web <n>.
  const live = s.live
  const rollbackTarget = live
    ? [...s.revisions]
        .reverse()
        .find((r) => (r.status === 'deployed' || r.status === 'superseded') && (r.tag !== live.tag || r.replicas !== live.replicas))
    : undefined

  // Pending revisions settle after a short wait, like helm --wait watching the rollout.
  useEffect(() => {
    if (!s.busy) return
    const t = window.setTimeout(() => {
      setS((prev) => {
        const revs = prev.revisions.map((r) => ({ ...r }))
        const cur = revs[revs.length - 1]
        const failed = cur.tag === BAD_TAG
        if (failed) {
          cur.status = 'failed'
          cur.description = `Upgrade "web" failed: context deadline exceeded`
          return { ...prev, revisions: revs, busy: false, live: { tag: cur.tag, replicas: cur.replicas, healthy: false } }
        }
        for (const r of revs) if (r.status === 'deployed') r.status = 'superseded'
        cur.status = 'deployed'
        return { ...prev, revisions: revs, busy: false, live: { tag: cur.tag, replicas: cur.replicas, healthy: true } }
      })
    }, 1400)
    return () => window.clearTimeout(t)
  }, [s.busy])

  const push = (status: Status, tag: string, replicas: number, description: string) =>
    setS((prev) => ({
      ...prev,
      busy: true,
      revisions: [...prev.revisions, { n: prev.revisions.length + 1, status, tag, replicas, description }],
      // The new manifest goes to the API server right away; --wait then watches it roll out.
      live: { tag, replicas, healthy: tag !== BAD_TAG },
    }))

  const install = () => push('pending-install', '1.4.0', 2, 'Install complete')
  const upgrade = () => deployed && push('pending-upgrade', nextTag(deployed.tag), deployed.replicas, 'Upgrade complete')
  const scale = () => deployed && push('pending-upgrade', deployed.tag, deployed.replicas + 1, 'Upgrade complete')
  const badUpgrade = () => deployed && push('pending-upgrade', BAD_TAG, deployed.replicas, '')
  const rollback = () =>
    rollbackTarget && push('pending-rollback', rollbackTarget.tag, rollbackTarget.replicas, `Rollback to ${rollbackTarget.n}`)
  const uninstall = () =>
    setS((prev) => ({
      ...prev,
      live: null,
      // Without --keep-history, uninstall deletes the release records too.
      revisions: [],
    }))

  return (
    <div className="dg eco eco-hist">
      <div className="eco-hist-grid">
        <div className="eco-panel eco-hist-table">
          <div className="eco-caption">
            helm history web <span>revisions, oldest first</span>
          </div>
          <div className="eco-hist-rows" aria-live="polite">
            {s.revisions.length === 0 && <div className="eco-empty">No release named web. Install the chart.</div>}
            <AnimatePresence initial={false}>
              {s.revisions.map((r) => (
                <motion.div
                  key={r.n}
                  layout
                  className={`eco-rev is-${r.status}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                >
                  <span className="eco-rev-n">{r.n}</span>
                  <span className="eco-rev-status">{r.status}</span>
                  <span className="eco-rev-chart">
                    web-0.3.0 <small>app {r.tag}</small>
                  </span>
                  <span className="eco-rev-desc">{r.status.startsWith('pending') ? '…' : r.description}</span>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>

        <div className="eco-panel eco-hist-cluster">
          <div className="eco-caption">
            namespace default <span>what's in the cluster</span>
          </div>
          <div className="eco-hist-obj">
            <div className="eco-obj-kind">Deployment</div>
            {s.live ? (
              <>
                <div className="eco-obj-name">web</div>
                <div className="eco-obj-meta">image web:{s.live.tag}</div>
                <div className="eco-pods">
                  {Array.from({ length: s.live.replicas }, (_, i) => (
                    <motion.i
                      key={`${s.live!.tag}-${i}`}
                      className={s.live!.healthy ? 'is-ok' : 'is-bad'}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: i * 0.08 }}
                      title={s.live!.healthy ? 'Running' : 'ImagePullBackOff'}
                    />
                  ))}
                  <span>{s.live.healthy ? 'Running' : 'ImagePullBackOff'}</span>
                </div>
              </>
            ) : (
              <div className="eco-empty">none</div>
            )}
          </div>
          <div className="eco-obj-kind eco-gap">Secrets, type helm.sh/release.v1</div>
          <ul className="eco-secrets">
            <AnimatePresence initial={false}>
              {s.revisions.map((r) => (
                <motion.li key={r.n} layout initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                  sh.helm.release.v1.web.v{r.n}
                  <small>status={r.status}</small>
                </motion.li>
              ))}
            </AnimatePresence>
            {s.revisions.length === 0 && <li className="eco-empty">none</li>}
          </ul>
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={install} disabled={exists || s.busy}>
          Install <small>helm install web</small>
        </button>
        <button type="button" onClick={upgrade} disabled={!deployed || s.busy}>
          Upgrade <small>new app version</small>
        </button>
        <button type="button" onClick={scale} disabled={!deployed || s.busy}>
          Upgrade <small>--set replicaCount={deployed ? deployed.replicas + 1 : 3}</small>
        </button>
        <button type="button" className="is-bad" onClick={badUpgrade} disabled={!deployed || s.busy}>
          Upgrade <small>with a typo'd tag</small>
        </button>
        <button type="button" onClick={rollback} disabled={!rollbackTarget || s.busy}>
          Roll back <small>{rollbackTarget ? `to ${rollbackTarget.n}` : 'nothing older'}</small>
        </button>
        <button type="button" className="is-quiet" onClick={uninstall} disabled={!exists || s.busy}>
          Uninstall
        </button>
      </div>
      <p className="dg-note">
        Every install and upgrade here runs with <code>--wait</code>. Without it, Helm records the typo'd upgrade as deployed the moment the API server
        accepts the manifest, and the broken pods are yours to notice.
      </p>
    </div>
  )
}
