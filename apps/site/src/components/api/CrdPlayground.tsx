import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

interface Sample {
  id: string
  label: string
  name: string
  yaml: string
  /** The API server's answer once the CRD is installed. */
  result: { ok: boolean; out: string; spec?: string; replicas?: number }
}

const samples: Sample[] = [
  {
    id: 'valid',
    label: 'Valid',
    name: 'nightly-report',
    yaml: `apiVersion: stable.example.com/v1
kind: CronTab
metadata:
  name: nightly-report
spec:
  cronSpec: "0 3 * * *"
  image: report:2.4
  replicas: 2`,
    result: { ok: true, out: 'crontab.stable.example.com/nightly-report created', spec: '0 3 * * *', replicas: 2 },
  },
  {
    id: 'replicas',
    label: 'replicas: 15',
    name: 'thumbnailer',
    yaml: `apiVersion: stable.example.com/v1
kind: CronTab
metadata:
  name: thumbnailer
spec:
  cronSpec: "*/5 * * * *"
  image: thumbs:1.0
  replicas: 15`,
    result: {
      ok: false,
      out: 'The CronTab "thumbnailer" is invalid: spec.replicas: Invalid value: 15: spec.replicas in body should be less than or equal to 10',
    },
  },
  {
    id: 'cron',
    label: 'Bad cronSpec',
    name: 'cleanup',
    yaml: `apiVersion: stable.example.com/v1
kind: CronTab
metadata:
  name: cleanup
spec:
  cronSpec: "* * * *"
  image: cleanup:0.9
  replicas: 1`,
    result: {
      ok: false,
      out: 'The CronTab "cleanup" is invalid: spec.cronSpec: Invalid value: "* * * *": spec.cronSpec in body should match \'^(\\d+|\\*)(/\\d+)?(\\s+(\\d+|\\*)(/\\d+)?){4}$\'',
    },
  },
  {
    id: 'unknown',
    label: 'Unknown field',
    name: 'backup',
    yaml: `apiVersion: stable.example.com/v1
kind: CronTab
metadata:
  name: backup
spec:
  cronSpec: "30 1 * * *"
  image: backup:3.1
  replicas: 1
  retries: 3`,
    result: {
      ok: false,
      out: 'Error from server (BadRequest): error when creating "backup.yaml": CronTab in version "v1" cannot be handled as a CronTab: strict decoding error: unknown field "spec.retries"',
    },
  },
]

const builtIn = ['/api/v1/namespaces/{ns}/pods', '/api/v1/namespaces/{ns}/services', '/apis/apps/v1/namespaces/{ns}/deployments']
const CUSTOM = '/apis/stable.example.com/v1/namespaces/{ns}/crontabs'

const crd = `apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: crontabs.stable.example.com
spec:
  group: stable.example.com
  scope: Namespaced
  names:
    plural: crontabs
    singular: crontab
    kind: CronTab
    shortNames: [ct]
  versions:
    - name: v1
      served: true
      storage: true
      additionalPrinterColumns:
        - name: Spec
          type: string
          jsonPath: .spec.cronSpec
        - name: Replicas
          type: integer
          jsonPath: .spec.replicas
      schema:
        openAPIV3Schema:
          type: object
          properties:
            spec:
              type: object
              properties:
                cronSpec:
                  type: string
                  pattern: '^(\\d+|\\*)(/\\d+)?(\\s+(\\d+|\\*)(/\\d+)?){4}$'
                image:
                  type: string
                replicas:
                  type: integer
                  minimum: 1
                  maximum: 10`

interface Stored {
  name: string
  spec: string
  replicas: number
}

/**
 * Install a CustomResourceDefinition and watch a new endpoint appear, then send CronTabs that the
 * API server validates against the CRD's schema. Lessons use it as <CrdPlayground />.
 */
export function CrdPlayground() {
  const [installed, setInstalled] = useState(false)
  const [pick, setPick] = useState('valid')
  const [stored, setStored] = useState<Stored[]>([])
  const [term, setTerm] = useState<{ id: number; cmd: string; out: string; ok: boolean }[]>([
    { id: 0, cmd: 'kubectl get crontabs', out: 'error: the server doesn\'t have a resource type "crontabs"', ok: false },
  ])
  const sample = samples.find((s) => s.id === pick)!

  const run = (cmd: string, out: string, ok: boolean) => setTerm((t) => [{ id: (t[0]?.id ?? 0) + 1, cmd, out, ok }, ...t].slice(0, 3))

  const toggleCrd = () => {
    if (installed) {
      setInstalled(false)
      setStored([])
      run('kubectl delete crd crontabs.stable.example.com', 'customresourcedefinition.apiextensions.k8s.io "crontabs.stable.example.com" deleted', true)
    } else {
      setInstalled(true)
      run('kubectl apply -f crontab-crd.yaml', 'customresourcedefinition.apiextensions.k8s.io/crontabs.stable.example.com created', true)
    }
  }

  const send = () => {
    const cmd = `kubectl apply -f ${sample.name}.yaml`
    if (!installed) {
      run(cmd, `error: resource mapping not found for name: "${sample.name}" namespace: "" from "${sample.name}.yaml": no matches for kind "CronTab" in version "stable.example.com/v1"\nensure CRDs are installed first`, false)
      return
    }
    const r = sample.result
    if (r.ok && !stored.some((s) => s.name === sample.name)) setStored((list) => [...list, { name: sample.name, spec: r.spec!, replicas: r.replicas! }])
    run(cmd, stored.some((s) => s.name === sample.name) && r.ok ? `crontab.stable.example.com/${sample.name} unchanged` : r.out, r.ok)
  }

  return (
    <div className="dg ax crd">
      <div className="crd-top">
        <div className={`ax-panel crd-api${installed ? ' is-on' : ''}`}>
          <div className="ax-caption">
            API server <span>resource paths it serves</span>
          </div>
          <ul>
            {builtIn.map((p) => (
              <li key={p}>{p}</li>
            ))}
            <AnimatePresence>
              {installed && (
                <motion.li
                  key="custom"
                  className="is-new"
                  initial={{ opacity: 0, height: 0, x: -10 }}
                  animate={{ opacity: 1, height: 'auto', x: 0 }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                >
                  {CUSTOM}
                </motion.li>
              )}
            </AnimatePresence>
          </ul>
          <div className="dg-actions">
            <button type="button" className={installed ? 'is-bad' : undefined} onClick={toggleCrd}>
              {installed ? 'Delete the CRD' : 'Install the CRD'}
            </button>
          </div>
        </div>
        <details className="ax-panel crd-def">
          <summary>
            <span className="ax-caption">crontab-crd.yaml</span>
          </summary>
          <pre>
            <code>{crd}</code>
          </pre>
        </details>
      </div>

      <div className="crd-send">
        <div className="crd-samples" role="radiogroup" aria-label="Which CronTab to send">
          {samples.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={s.id === pick} className={s.id === pick ? 'is-on' : undefined} onClick={() => setPick(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <pre className="ax-panel crd-yaml">
          <code>{sample.yaml}</code>
        </pre>
        <div className="dg-actions">
          <button type="button" onClick={send}>
            Send it <small>kubectl apply</small>
          </button>
        </div>
      </div>

      <div className="ax-panel crd-term" aria-live="polite">
        <AnimatePresence initial={false}>
          {term.map((t) => (
            <motion.div key={t.id} className="crd-run" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} transition={{ duration: 0.3 }}>
              <div className="ct-cmd">$ {t.cmd}</div>
              <div className={t.ok ? 'is-good' : 'is-bad'}>{t.out}</div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="ax-panel crd-list">
        <div className="ax-caption">
          kubectl get ct <span>{installed ? `${stored.length} stored` : 'no such type'}</span>
        </div>
        {installed && (
          <table>
            <thead>
              <tr>
                <th>NAME</th>
                <th>SPEC</th>
                <th>REPLICAS</th>
              </tr>
            </thead>
            <tbody>
              <AnimatePresence>
                {stored.map((s) => (
                  <motion.tr key={s.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <td>{s.name}</td>
                    <td>{s.spec}</td>
                    <td>{s.replicas}</td>
                  </motion.tr>
                ))}
              </AnimatePresence>
              {stored.length === 0 && (
                <tr>
                  <td colSpan={3} className="crd-empty">
                    No resources found in default namespace.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
