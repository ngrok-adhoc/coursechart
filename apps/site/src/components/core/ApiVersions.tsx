import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

interface Version {
  apiVersion: string
  /** First minor release that serves it; 0 means before the range shown. */
  from: number
  /** First minor release that marks it deprecated, if any. */
  deprecated?: number
  /** First minor release that no longer serves it, if any. */
  until?: number
}

interface Kind {
  kind: string
  resource: string
  /** The stable apiVersion to move to. */
  ga: string
  versions: Version[]
}

// From the Kubernetes deprecated API migration guide.
const KINDS: Kind[] = [
  {
    kind: 'Deployment',
    resource: 'deployment.apps',
    ga: 'apps/v1',
    versions: [
      { apiVersion: 'extensions/v1beta1', from: 0, deprecated: 9, until: 16 },
      { apiVersion: 'apps/v1beta2', from: 0, deprecated: 9, until: 16 },
      { apiVersion: 'apps/v1', from: 9 },
    ],
  },
  {
    kind: 'Ingress',
    resource: 'ingress.networking.k8s.io',
    ga: 'networking.k8s.io/v1',
    versions: [
      { apiVersion: 'extensions/v1beta1', from: 0, deprecated: 14, until: 22 },
      { apiVersion: 'networking.k8s.io/v1beta1', from: 14, deprecated: 19, until: 22 },
      { apiVersion: 'networking.k8s.io/v1', from: 19 },
    ],
  },
  {
    kind: 'CronJob',
    resource: 'cronjob.batch',
    ga: 'batch/v1',
    versions: [
      { apiVersion: 'batch/v1beta1', from: 0, deprecated: 21, until: 25 },
      { apiVersion: 'batch/v1', from: 21 },
    ],
  },
  {
    kind: 'HorizontalPodAutoscaler',
    resource: 'horizontalpodautoscaler.autoscaling',
    ga: 'autoscaling/v2',
    versions: [
      { apiVersion: 'autoscaling/v1', from: 0 },
      { apiVersion: 'autoscaling/v2beta2', from: 12, deprecated: 23, until: 26 },
      { apiVersion: 'autoscaling/v2', from: 23 },
    ],
  },
]

const MIN = 9
const MAX = 30

type State = 'later' | 'served' | 'deprecated' | 'removed'

function stateAt(v: Version, minor: number): State {
  if (minor < v.from) return 'later'
  if (v.until && minor >= v.until) return 'removed'
  return v.deprecated && minor >= v.deprecated ? 'deprecated' : 'served'
}

/**
 * Drag through Kubernetes releases and watch which apiVersions of a kind the API server serves. Pick the apiVersion
 * your manifest uses to see what kubectl apply says on that release.
 */
export function ApiVersions() {
  const [kindName, setKindName] = useState('Ingress')
  const [minor, setMinor] = useState(18)
  const k = KINDS.find((x) => x.kind === kindName)!
  const [mine, setMine] = useState(k.versions[0].apiVersion)
  const manifest = k.versions.find((v) => v.apiVersion === mine) ?? k.versions[0]
  const s = stateAt(manifest, minor)
  const ga = k.ga

  const pickKind = (name: string) => {
    setKindName(name)
    setMine(KINDS.find((x) => x.kind === name)!.versions[0].apiVersion)
  }

  const x = (m: number) => ((m - MIN) / (MAX - MIN)) * 100

  return (
    <div className="dg cx">
      <div className="dg-controls">
        <Segment label="kind" value={kindName} options={KINDS.map((x) => x.kind)} onChange={pickKind} format={(v) => (v === 'HorizontalPodAutoscaler' ? 'HPA' : v)} />
      </div>

      <div className="cx-lanes">
        {k.versions.map((v) => {
          const st = stateAt(v, minor)
          return (
            <button key={v.apiVersion} type="button" className={`cx-lane${v.apiVersion === mine ? ' is-mine' : ''}`} aria-pressed={v.apiVersion === mine} onClick={() => setMine(v.apiVersion)}>
              <span className="cx-lane-name">
                <span className="cx-mono">{v.apiVersion}</span>
                <span className={`cx-badge is-${st}`}>{st === 'later' ? 'not yet' : st === 'deprecated' ? 'served, deprecated' : st}</span>
              </span>
              <span className="cx-track">
                <span className="cx-bar" style={{ left: `${x(Math.max(v.from, MIN))}%`, width: `${x(v.until ?? MAX + 0.001) - x(Math.max(v.from, MIN))}%` }} />
                <motion.span className="cx-now" animate={{ left: `${x(minor)}%` }} transition={{ type: 'spring', stiffness: 400, damping: 34 }} />
              </span>
            </button>
          )
        })}
      </div>

      <label className="cx-slider">
        <span className="cx-kind">release</span>
        <input type="range" min={MIN} max={MAX} value={minor} onChange={(e) => setMinor(Number(e.target.value))} aria-label="Kubernetes release" />
        <span className="cx-mono">v1.{minor}</span>
      </label>

      <div className={`wl-status${s === 'served' ? ' is-good' : s === 'deprecated' ? '' : ' is-bad'}`} aria-live="polite">
        <span className="wl-prompt">$ kubectl apply -f web.yaml   # apiVersion: {mine}</span>
        {s === 'served' && <span>{k.resource}/web created</span>}
        {s === 'deprecated' && (
          <>
            {minor >= 19 && (
              <span className="cx-warn">
                Warning: {mine} {k.kind} is deprecated in v1.{manifest.deprecated}+, unavailable in v1.{manifest.until}+; use {ga} {k.kind}
              </span>
            )}
            <span>{k.resource}/web created</span>
          </>
        )}
        {(s === 'removed' || s === 'later') && (
          <span>
            error: resource mapping not found for name: "web" namespace: "" from "web.yaml": no matches for kind "{k.kind}" in version "{mine}"
          </span>
        )}
      </div>

      <p className="dg-note">
        {s === 'removed'
          ? `v1.${minor} doesn’t serve ${mine} at all. Objects created through it are still stored and readable as ${ga}; only the old manifests and clients break.`
          : s === 'deprecated'
            ? `Still works, but ${ga} is available and ${mine} stops being served in v1.${manifest.until}. ${minor >= 19 ? 'Since v1.19 the API server sends a warning with every request.' : 'Before v1.19 nothing warns you.'}`
            : s === 'later'
              ? `${mine} isn’t served yet in v1.${minor}.`
              : `${mine} is served in v1.${minor}.`}
      </p>
    </div>
  )
}
