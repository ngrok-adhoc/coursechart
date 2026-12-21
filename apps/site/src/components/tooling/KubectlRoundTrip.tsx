import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'

type StageId = 'client' | 'authn' | 'authz' | 'admission' | 'etcd' | 'kubelet'

interface Request {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  headers?: string[]
  /** What the authorizer checks, as verb and resource. */
  authz: string
  /** Reads skip admission; writes and connects go through it. */
  write: boolean
  /** Where the API server goes for the answer. */
  target: 'etcd' | 'kubelet'
  status: string
  note: string
}

interface Command {
  id: string
  label: string
  line: string
  requests: Request[]
  output: string
}

const NS = '/api/v1/namespaces/default'

const commands = (exists: boolean): Command[] => [
  {
    id: 'get',
    label: 'get',
    line: 'kubectl get pods',
    requests: [
      {
        method: 'GET',
        path: `${NS}/pods?limit=500`,
        headers: ['Accept: application/json;as=Table;v=v1;g=meta.k8s.io, application/json'],
        authz: 'list pods',
        write: false,
        target: 'etcd',
        status: '200 OK',
        note: 'kubectl asks for a Table, so the server decides the columns.',
      },
    ],
    output: `NAME             READY   STATUS    RESTARTS   AGE
web              2/2     Running   0          3h
web-7f9c-x2k4q   1/1     Running   0          2d
web-7f9c-p8dzm   1/1     Running   0          2d`,
  },
  {
    id: 'describe',
    label: 'describe',
    line: 'kubectl describe pod web',
    requests: [
      {
        method: 'GET',
        path: `${NS}/pods/web`,
        authz: 'get pods',
        write: false,
        target: 'etcd',
        status: '200 OK',
        note: 'First the pod itself.',
      },
      {
        method: 'GET',
        path: `${NS}/events?fieldSelector=involvedObject.name=web,…`,
        authz: 'list events',
        write: false,
        target: 'etcd',
        status: '200 OK',
        note: 'Then the events about it. describe stitches several calls into one page.',
      },
    ],
    output: `Name:         web
Namespace:    default
Node:         node-a/10.0.0.11
Status:       Running
IP:           10.244.1.7
Containers:
  web:
    Image:    nginx:1.27
    State:    Running
Events:
  Normal  Scheduled  3h  default-scheduler  Successfully assigned default/web to node-a
  Normal  Started    3h  kubelet            Started container web`,
  },
  exists
    ? {
        id: 'apply',
        label: 'apply',
        line: 'kubectl apply -f web.yaml',
        requests: [
          {
            method: 'GET',
            path: `${NS}/pods/web`,
            authz: 'get pods',
            write: false,
            target: 'etcd',
            status: '200 OK',
            note: 'apply reads the live object to work out what changed.',
          },
          {
            method: 'PATCH',
            path: `${NS}/pods/web`,
            headers: ['Content-Type: application/strategic-merge-patch+json'],
            authz: 'patch pods',
            write: true,
            target: 'etcd',
            status: '200 OK',
            note: 'It sends only the difference between your file and the live object.',
          },
        ],
        output: 'pod/web configured',
      }
    : {
        id: 'apply',
        label: 'apply',
        line: 'kubectl apply -f web.yaml',
        requests: [
          {
            method: 'GET',
            path: `${NS}/pods/web`,
            authz: 'get pods',
            write: false,
            target: 'etcd',
            status: '404 Not Found',
            note: 'apply reads the live object first. There is none yet.',
          },
          {
            method: 'POST',
            path: `${NS}/pods`,
            headers: ['Content-Type: application/json'],
            authz: 'create pods',
            write: true,
            target: 'etcd',
            status: '201 Created',
            note: 'So it creates the pod from your file.',
          },
        ],
        output: 'pod/web created',
      },
  {
    id: 'logs',
    label: 'logs',
    line: 'kubectl logs -f web',
    requests: [
      {
        method: 'GET',
        path: `${NS}/pods/web/log?follow=true`,
        authz: 'get pods/log',
        write: false,
        target: 'kubelet',
        status: '200 OK · streaming',
        note: 'Logs live on the node, so the API server asks that node’s kubelet and streams the answer back.',
      },
    ],
    output: `10.244.2.13 - - "GET / HTTP/1.1" 200 615
10.244.2.13 - - "GET /healthz HTTP/1.1" 200 2
10.244.1.22 - - "GET /api HTTP/1.1" 404 153
▌`,
  },
  {
    id: 'exec',
    label: 'exec',
    line: 'kubectl exec -it web -- sh',
    requests: [
      {
        method: 'GET',
        path: `${NS}/pods/web/exec?command=sh&stdin=true&stdout=true&tty=true`,
        headers: ['Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Protocol: v5.channel.k8s.io'],
        authz: 'create pods/exec',
        write: true,
        target: 'kubelet',
        status: '101 Switching Protocols',
        note: 'The request upgrades to a WebSocket that carries your keystrokes in and the shell’s output back.',
      },
    ],
    output: `/ # hostname
web
/ # ▌`,
  },
  {
    id: 'delete',
    label: 'delete',
    line: 'kubectl delete pod web',
    requests: [
      {
        method: 'DELETE',
        path: `${NS}/pods/web`,
        authz: 'delete pods',
        write: true,
        target: 'etcd',
        status: '200 OK',
        note: 'A write, so admission control gets a say before the deletion is recorded.',
      },
    ],
    output: 'pod "web" deleted from default namespace',
  },
]

const STAGES: { id: StageId; name: string; does: string }[] = [
  { id: 'client', name: 'kubectl', does: 'Builds an HTTPS request from kubeconfig' },
  { id: 'authn', name: 'Authentication', does: 'Who is asking?' },
  { id: 'authz', name: 'Authorization', does: 'May they do this?' },
  { id: 'admission', name: 'Admission', does: 'Change or reject writes' },
  { id: 'etcd', name: 'etcd', does: 'Stores every object' },
  { id: 'kubelet', name: 'kubelet', does: 'Agent on the pod’s node' },
]

const PASS_BADGE: Record<StageId, (r: Request) => string> = {
  client: () => 'sent over TLS',
  authn: () => 'user alice',
  authz: (r) => `allowed: ${r.authz}`,
  admission: () => 'admitted',
  etcd: (r) => (r.write ? 'written' : 'read'),
  kubelet: () => 'streaming',
}

const STEP_MS = 440

type Visit = 'pass' | 'skip' | 'fail' | 'idle'

/**
 * Pick a kubectl command and watch the HTTP requests it sends travel through the API server's
 * authentication, authorization and admission stages, then on to etcd or the kubelet.
 * Lessons use it as <KubectlRoundTrip />.
 */
export function KubectlRoundTrip() {
  const [exists, setExists] = useState(false)
  const [allowed, setAllowed] = useState(true)
  const [cmdId, setCmdId] = useState('get')
  const [reqIndex, setReqIndex] = useState(0)
  /** Index into the stage path of the current request, or path.length once the answer is back. */
  const [step, setStep] = useState(0)
  const [run, setRun] = useState(0)
  const timer = useRef<number>(0)

  const cmd = commands(exists).find((c) => c.id === cmdId)!
  const req = cmd.requests[Math.min(reqIndex, cmd.requests.length - 1)]
  const path: StageId[] = ['client', 'authn', 'authz', 'admission', req.target]
  const failsAt = allowed ? -1 : 2
  const end = failsAt >= 0 ? failsAt : path.length - 1
  const lastReq = reqIndex >= cmd.requests.length - 1 || failsAt >= 0
  const done = step > end && lastReq

  useEffect(() => {
    window.clearTimeout(timer.current)
    if (step <= end) {
      timer.current = window.setTimeout(() => setStep((s) => s + 1), step === 0 ? STEP_MS * 1.2 : STEP_MS)
    } else if (!lastReq) {
      timer.current = window.setTimeout(() => {
        setReqIndex((i) => i + 1)
        setStep(0)
      }, STEP_MS * 2.4)
    }
    return () => window.clearTimeout(timer.current)
  }, [step, end, lastReq, run])

  const start = (id = cmdId) => {
    setCmdId(id)
    setReqIndex(0)
    setStep(0)
    setRun((r) => r + 1)
  }

  // A stage shows its result once the request has moved past it.
  const visit = (id: StageId): Visit => {
    const i = path.indexOf(id)
    if (i >= step || i > end) return 'idle'
    if (i === failsAt) return 'fail'
    if (id === 'admission' && !req.write) return 'skip'
    return 'pass'
  }

  const active = step <= end ? path[step] : null
  const status = failsAt >= 0 ? '403 Forbidden' : req.status
  const [verb, resource] = req.authz.split(' ')
  const named = /\/web(\/|\?|$)/.test(req.path)
  const forbidden = `Error from server (Forbidden): ${resource.split('/')[0]}${named ? ' "web"' : ''} is forbidden: User "alice" cannot ${verb} resource "${resource}" in API group "" in the namespace "default"`

  const renderStage = (id: StageId) => {
    const s = STAGES.find((x) => x.id === id)!
    const v = visit(id)
    const offPath = !path.includes(id)
    const badge = offPath ? '' : v === 'skip' ? 'skipped: a read' : v === 'fail' ? `denied: ${req.authz}` : v === 'pass' ? PASS_BADGE[id](req) : ''
    return (
      <div className={`tl-stage is-${offPath ? 'off' : v}${active === id ? ' is-active' : ''}`}>
        <div className="tl-stage-dot">
          {active === id && <motion.span layoutId="tl-packet" className={`tl-packet${req.write ? ' is-write' : ''}`} transition={{ type: 'spring', stiffness: 260, damping: 28 }} />}
        </div>
        <div className="tl-stage-text">
          <strong>{s.name}</strong>
          <span>{s.does}</span>
          <em className="tl-stage-badge">{badge || ' '}</em>
        </div>
      </div>
    )
  }

  return (
    <div className="dg tl">
      <div className="tl-chips" role="radiogroup" aria-label="Command">
        {commands(exists).map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={c.id === cmdId} className={c.id === cmdId ? 'is-on' : undefined} onClick={() => start(c.id)}>
            {c.label}
          </button>
        ))}
      </div>

      <div className="tl-term tl-term--prompt">
        <span className="tl-dollar">$</span> {cmd.line}
      </div>

      <div className="tl-track" aria-label="Where the request goes">
        {renderStage('client')}
        <div className="tl-api">
          <div className="tl-api-label">API server</div>
          {renderStage('authn')}
          {renderStage('authz')}
          {renderStage('admission')}
        </div>
        <div className="tl-back">
          {renderStage('etcd')}
          {renderStage('kubelet')}
        </div>
      </div>

      <div className="tl-req">
        <div className="tl-req-head">
          <span className="dg-caption">
            Request {Math.min(reqIndex, cmd.requests.length - 1) + 1}/{cmd.requests.length}
          </span>
          <AnimatePresence mode="wait">
            {step > end && (
              <motion.span key={`${run}-${reqIndex}`} className={`tl-status${failsAt >= 0 || status.startsWith('4') ? ' is-bad' : ''}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {status}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <code className="tl-req-line">
          <span className={`tl-method is-${req.method.toLowerCase()}`}>{req.method}</span> {req.path}
        </code>
        {req.headers?.map((h) => (
          <code key={h} className="tl-req-header">
            {h}
          </code>
        ))}
        <p className="tl-req-note">{failsAt >= 0 ? `No RBAC rule lets alice ${req.authz}, so the API server stops the request at authorization.` : req.note}</p>
      </div>

      <div className="tl-term tl-term--out" aria-live="polite">
        <AnimatePresence mode="wait">
          {done ? (
            <motion.pre key={`out-${run}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className={failsAt >= 0 ? 'is-bad' : undefined}>
              {failsAt >= 0 ? forbidden : cmd.output}
            </motion.pre>
          ) : (
            <motion.pre key={`wait-${run}`} className="tl-waiting" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              waiting for the API server…
            </motion.pre>
          )}
        </AnimatePresence>
      </div>

      <div className="dg-controls">
        <label className="dg-field dg-check">
          <input type="checkbox" checked={allowed} onChange={(e) => (setAllowed(e.target.checked), start())} />
          <span>RBAC allows alice</span>
        </label>
        {cmdId === 'apply' && (
          <label className="dg-field dg-check">
            <input type="checkbox" checked={exists} onChange={(e) => (setExists(e.target.checked), start())} />
            <span>pod/web already exists</span>
          </label>
        )}
        <button type="button" className="tl-replay" onClick={() => start()}>
          Replay
        </button>
      </div>
    </div>
  )
}
