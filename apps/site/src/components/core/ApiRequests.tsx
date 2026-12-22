import { motion } from 'motion/react'
import { useState } from 'react'
import { Segment } from '../workloads/ui'

type Scope = 'shop' | 'all'

interface Req {
  cmd: (all: boolean) => string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  group: string
  resource: string
  name?: string
  sub?: string
  query?: string
  /** False for commands that only make sense in one namespace. */
  allNamespaces?: boolean
  verb: string
  status: string
  body: string
  note: string
}

const REQS: Record<string, Req> = {
  list: {
    cmd: (all) => `kubectl get pods${all ? ' -A' : ''}`,
    method: 'GET',
    group: '/api/v1',
    resource: 'pods',
    query: 'limit=500',
    allNamespaces: true,
    verb: 'list',
    status: '200 OK',
    body: '{"kind":"PodList","metadata":{"resourceVersion":"48291","continue":""},"items":[…]}',
    note: 'A GET on a collection is list. kubectl asks for 500 at a time and follows the continue token for more.',
  },
  get: {
    cmd: () => 'kubectl get pod web-7d9f-x2k4q',
    method: 'GET',
    group: '/api/v1',
    resource: 'pods',
    name: 'web-7d9f-x2k4q',
    verb: 'get',
    status: '200 OK',
    body: '{"kind":"Pod","metadata":{"name":"web-7d9f-x2k4q","resourceVersion":"48270"},"spec":{…},"status":{…}}',
    note: 'The same GET on one object is get, a separate RBAC verb from list.',
  },
  watch: {
    cmd: (all) => `kubectl get pods -w${all ? ' -A' : ''}`,
    method: 'GET',
    group: '/api/v1',
    resource: 'pods',
    query: 'watch=true&resourceVersion=48291',
    allNamespaces: true,
    verb: 'watch',
    status: '200 OK, kept open',
    body: '{"type":"MODIFIED","object":{"kind":"Pod",…}}\n{"type":"DELETED","object":{"kind":"Pod",…}}',
    note: 'kubectl lists first, then watches from the list’s resourceVersion. The response never ends: each line is one change.',
  },
  create: {
    cmd: () => 'kubectl create -f deploy.yaml',
    method: 'POST',
    group: '/apis/apps/v1',
    resource: 'deployments',
    query: 'fieldManager=kubectl-create',
    verb: 'create',
    status: '201 Created',
    body: '{"kind":"Deployment","metadata":{"name":"web","uid":"3f1c…","resourceVersion":"48302"},…}',
    note: 'POST to the collection creates. The server fills in uid, resourceVersion and defaults and sends the stored object back.',
  },
  apply: {
    cmd: () => 'kubectl apply --server-side -f deploy.yaml',
    method: 'PATCH',
    group: '/apis/apps/v1',
    resource: 'deployments',
    name: 'web',
    query: 'fieldManager=kubectl&force=false',
    verb: 'patch',
    status: '200 OK',
    body: 'Content-Type: application/apply-patch+yaml',
    note: 'Server-side apply is a PATCH with its own content type. If the object doesn’t exist yet, the same PATCH creates it.',
  },
  scale: {
    cmd: () => 'kubectl scale deploy web --replicas=5',
    method: 'PATCH',
    group: '/apis/apps/v1',
    resource: 'deployments',
    name: 'web',
    sub: 'scale',
    verb: 'patch',
    status: '200 OK',
    body: '{"kind":"Scale","spec":{"replicas":5},"status":{"replicas":3}}',
    note: 'A subresource is a separate endpoint with its own RBAC. Someone allowed to patch deployments/scale can resize web without editing anything else in it.',
  },
  status: {
    cmd: () => 'a controller writing status',
    method: 'PUT',
    group: '/apis/apps/v1',
    resource: 'deployments',
    name: 'web',
    sub: 'status',
    verb: 'update',
    status: '409 Conflict',
    body: '{"kind":"Status","reason":"Conflict","message":"the object has been modified; please apply your changes to the latest version and try again"}',
    note: 'PUT replaces the whole object and carries the resourceVersion it read. If someone wrote in between, the server answers 409 and the client reads again.',
  },
  logs: {
    cmd: () => 'kubectl logs web-7d9f-x2k4q --tail=20',
    method: 'GET',
    group: '/api/v1',
    resource: 'pods',
    name: 'web-7d9f-x2k4q',
    sub: 'log',
    query: 'tailLines=20',
    verb: 'get',
    status: '200 OK, text/plain',
    body: 'starting web 2.4\nlistening on :8080',
    note: 'pods/log is a subresource. The API server fetches it from the kubelet on the pod’s node.',
  },
  delete: {
    cmd: () => 'kubectl delete pod web-7d9f-x2k4q',
    method: 'DELETE',
    group: '/api/v1',
    resource: 'pods',
    name: 'web-7d9f-x2k4q',
    verb: 'delete',
    status: '200 OK',
    body: '{"kind":"Pod","metadata":{"name":"web-7d9f-x2k4q","deletionTimestamp":"…","deletionGracePeriodSeconds":30},…}',
    note: 'The pod comes back with a deletionTimestamp and stays until its containers stop. One DELETE on the collection with a labelSelector would be deletecollection, a separate RBAC verb.',
  },
}

const ORDER = Object.keys(REQS)

/**
 * Pick a kubectl command and see the HTTP request it becomes: method, path piece by piece, query, the RBAC verb the
 * API server checks, and a trimmed response. Switch the namespace to see the cluster-wide form of the same path.
 */
export function ApiRequests() {
  const [key, setKey] = useState('list')
  const [scope, setScope] = useState<Scope>('shop')
  const r = REQS[key]
  const all = scope === 'all' && !!r.allNamespaces

  const parts: { text: string; kind: string; label: string }[] = [
    { text: r.group, kind: 'group', label: r.group === '/api/v1' ? 'core group, v1' : `group ${r.group.split('/')[2]}, ${r.group.split('/')[3]}` },
    ...(all ? [] : [{ text: '/namespaces/shop', kind: 'ns', label: 'namespace' }]),
    { text: `/${r.resource}`, kind: 'res', label: 'resource' },
    ...(r.name ? [{ text: `/${r.name}`, kind: 'name', label: 'name' }] : []),
    ...(r.sub ? [{ text: `/${r.sub}`, kind: 'sub', label: 'subresource' }] : []),
  ]
  const rbac = `${r.verb} ${r.resource}${r.sub ? `/${r.sub}` : ''}${r.group === '/api/v1' ? '' : ` (group ${r.group.split('/')[2]})`}`
  const bad = r.status.startsWith('409')

  return (
    <div className="dg cx">
      <div className="cx-cmds" role="radiogroup" aria-label="Command">
        {ORDER.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === key} className={k === key ? 'is-on' : undefined} onClick={() => setKey(k)}>
            {REQS[k].cmd(false).replace(/^kubectl /, '')}
          </button>
        ))}
      </div>
      <div className="dg-controls">
        <Segment label="namespace" value={scope} options={['shop', 'all'] as const} onChange={setScope} format={(v) => (v === 'shop' ? '-n shop' : '-A')} />
        {scope === 'all' && !r.allNamespaces && <span className="cx-muted">This one is always about one object, in shop.</span>}
      </div>

      <div className="cx-term">
        <span className="wl-prompt">
          {(r.cmd(all).startsWith('kubectl') ? `$ ${r.cmd(all)}` : `# ${r.cmd(all)}, no kubectl involved`).split(' ').map((w, i) => (
            <span key={i}>{i ? ' ' : ''}<span className="cx-word">{w}</span></span>
          ))}
        </span>
      </div>

      <motion.div key={`${key}-${all}`} className="cx-req" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
        <div className="cx-line">
          <span className={`cx-method is-${r.method.toLowerCase()}`}>{r.method}</span>
          <span className="cx-path">
            {parts.map((p, i) => (
              <motion.span key={p.kind} className={`cx-seg is-${p.kind}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.05 * i }}>
                {p.text}
                <small>{p.label}</small>
              </motion.span>
            ))}
            {r.query && <span className="cx-seg is-query">?{r.query}<small>query</small></span>}
          </span>
        </div>
        <div className="cx-checks">
          <span className="cx-kind">RBAC checks</span>
          <span className="cx-mono">{rbac}</span>
        </div>
        <div className={`cx-resp${bad ? ' is-bad' : ''}`}>
          <span className="cx-kind">{r.status}</span>
          <pre>{r.body}</pre>
        </div>
      </motion.div>

      <p className="dg-note">{r.note}</p>
    </div>
  )
}
