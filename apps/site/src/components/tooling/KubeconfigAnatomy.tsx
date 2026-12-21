import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { YamlLines, type YamlLine } from './YamlLines'

type Part = 'clusters' | 'users' | 'contexts' | 'current'
type Auth = 'cert' | 'token' | 'exec'

/** Each line belongs to a part, and a few lines are the names other parts refer to. */
interface Line {
  text: string
  part?: Part
  /** Marks the name a context refers to, or the context that current-context picks. */
  anchor?: 'cluster' | 'user' | 'context'
}

const AUTH: Record<Auth, Line[]> = {
  cert: [
    { text: '    client-certificate-data: LS0tLS1C…', part: 'users' },
    { text: '    client-key-data: LS0tLS1C…', part: 'users' },
  ],
  token: [{ text: '    token: eyJhbGciOiJSUzI1NiIs…', part: 'users' }],
  exec: [
    { text: '    exec:', part: 'users' },
    { text: '      apiVersion: client.authentication.k8s.io/v1', part: 'users' },
    { text: '      command: cloud-login', part: 'users' },
    { text: '      args: ["get-token", "--cluster", "shop-prod"]', part: 'users' },
    { text: '      interactiveMode: IfAvailable', part: 'users' },
  ],
}

const file = (auth: Auth): Line[] => [
  { text: 'apiVersion: v1' },
  { text: 'kind: Config' },
  { text: 'clusters:', part: 'clusters' },
  { text: '- name: shop-prod', part: 'clusters', anchor: 'cluster' },
  { text: '  cluster:', part: 'clusters' },
  { text: '    server: https://203.0.113.10:6443', part: 'clusters' },
  { text: '    certificate-authority-data: LS0tLS1C…', part: 'clusters' },
  { text: 'users:', part: 'users' },
  { text: '- name: alice', part: 'users', anchor: 'user' },
  { text: '  user:', part: 'users' },
  ...AUTH[auth],
  { text: 'contexts:', part: 'contexts' },
  { text: '- name: alice@shop-prod', part: 'contexts', anchor: 'context' },
  { text: '  context:', part: 'contexts' },
  { text: '    cluster: shop-prod', part: 'contexts' },
  { text: '    user: alice', part: 'contexts' },
  { text: '    namespace: checkout', part: 'contexts' },
  { text: 'current-context: alice@shop-prod', part: 'current' },
]

const PARTS: { id: Part; label: string }[] = [
  { id: 'clusters', label: 'clusters' },
  { id: 'users', label: 'users' },
  { id: 'contexts', label: 'contexts' },
  { id: 'current', label: 'current-context' },
]

/** What each part points at by name, so selecting it also lights up its targets. */
const REFS: Record<Part, Line['anchor'][]> = {
  clusters: [],
  users: [],
  contexts: ['cluster', 'user'],
  current: ['context'],
}

const EXPLAIN: Record<Part, string> = {
  clusters:
    'Where an API server is and how to trust it. server is the address kubectl connects to. certificate-authority-data is the certificate authority, base64 encoded, that signed the server’s certificate, so kubectl can tell it reached the real server.',
  users: '',
  contexts:
    'A context names one cluster, one user and, optionally, a namespace. It refers to the entries above by their names, so one cluster or user can appear in many contexts.',
  current: 'The context kubectl uses when a command doesn’t pass --context. Switching contexts rewrites this one line.',
}

const EXPLAIN_AUTH: Record<Auth, string> = {
  cert: 'A client certificate and its private key. kubectl presents them during the TLS handshake, and the API server reads your user name and groups from the certificate.',
  token: 'A bearer token. kubectl sends it in the Authorization header of every request.',
  exec: 'A credential plugin. When kubectl needs a credential, it runs this command and uses the token it prints, so no long-lived secret sits in the file. Managed clouds log you in this way.',
}

/**
 * A small kubeconfig, taken apart. Pick a part to see what it does and what it refers to, and switch how the
 * user proves who they are. Lessons use it as <KubeconfigAnatomy />.
 */
export function KubeconfigAnatomy() {
  const [part, setPart] = useState<Part>('contexts')
  const [auth, setAuth] = useState<Auth>('cert')

  const lines: YamlLine[] = file(auth).map((l) => {
    if (l.part === part) return { text: l.text, tone: 'lit' }
    if (l.anchor && REFS[part].includes(l.anchor)) return { text: l.text, tone: 'ref', note: '← by name' }
    return { text: l.text }
  })

  return (
    <div className="dg tl">
      <div className="tl-chips" role="radiogroup" aria-label="Part of the file">
        {PARTS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === part} className={p.id === part ? 'is-on' : undefined} onClick={() => setPart(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="tl-formats">
        <div className="tl-object">
          <div className="dg-caption tl-path">~/.kube/config</div>
          <YamlLines lines={lines} />
        </div>
        <div className="tl-printed">
          <div className="dg-caption">{PARTS.find((p) => p.id === part)!.label}</div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={part + (part === 'users' ? auth : '')} className="tl-explain" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
              {part === 'users' ? `How to prove who you are. Kubernetes keeps no user accounts: the API server only checks the credential. ${EXPLAIN_AUTH[auth]}` : EXPLAIN[part]}
            </motion.p>
          </AnimatePresence>
          <div className="tl-kc-control">
            <span className="dg-caption">alice proves who she is with</span>
            <span className="tl-chips" role="radiogroup" aria-label="Credential">
              {(
                [
                  ['cert', 'client certificate'],
                  ['token', 'token'],
                  ['exec', 'exec plugin'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={id === auth}
                  className={id === auth ? 'is-on' : undefined}
                  onClick={() => {
                    setAuth(id)
                    setPart('users')
                  }}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
