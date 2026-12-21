import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useState, type CSSProperties } from 'react'

type FileId = 'home' | 'prod' | 'staging'
type Section = 'clusters' | 'users' | 'contexts'

interface Entry {
  name: string
  detail: string
  /** For contexts: the user it names. */
  user?: string
  cluster?: string
}

interface File {
  id: FileId
  path: string
  color: string
  currentContext?: string
  clusters: Entry[]
  users: Entry[]
  contexts: Entry[]
}

const files = (unique: boolean): Record<FileId, File> => {
  const prodUser = unique ? 'alice-prod' : 'alice'
  const stagingUser = unique ? 'alice-staging' : 'alice'
  return {
    home: {
      id: 'home',
      path: '~/.kube/config',
      color: '#8fb8ff',
      currentContext: 'kind',
      clusters: [{ name: 'kind-dev', detail: 'https://127.0.0.1:41539' }],
      users: [{ name: 'kind-admin', detail: 'client certificate' }],
      contexts: [{ name: 'kind', cluster: 'kind-dev', user: 'kind-admin', detail: 'kind-dev · kind-admin' }],
    },
    prod: {
      id: 'prod',
      path: '~/work/prod.yaml',
      color: '#ffb45a',
      currentContext: 'prod',
      clusters: [{ name: 'prod-eu', detail: 'https://prod-eu.example.com:6443' }],
      users: [{ name: prodUser, detail: 'exec plugin: cloud-login' }],
      contexts: [{ name: 'prod', cluster: 'prod-eu', user: prodUser, detail: `prod-eu · ${prodUser}` }],
    },
    staging: {
      id: 'staging',
      path: '~/work/staging.yaml',
      color: '#9ff0c4',
      clusters: [{ name: 'staging', detail: 'https://10.20.0.8:6443' }],
      users: [{ name: stagingUser, detail: 'client certificate' }],
      contexts: [{ name: 'staging', cluster: 'staging', user: stagingUser, detail: `staging · ${stagingUser}` }],
    },
  }
}

type Mode = 'default' | 'env' | 'flag'

interface Row extends Entry {
  from: FileId
  /** Set when an earlier file already defined this name. */
  shadowedBy?: FileId
}

const SECTIONS: Section[] = ['clusters', 'users', 'contexts']

/**
 * Three kubeconfig files and the rules kubectl uses to combine them. Change how they are loaded, reorder
 * KUBECONFIG, and watch which entries win, which are dropped, and which contexts end up with the wrong
 * credentials. Lessons use it as <KubeconfigMerge />.
 */
export function KubeconfigMerge() {
  const [mode, setMode] = useState<Mode>('env')
  const [order, setOrder] = useState<FileId[]>(['home', 'prod', 'staging'])
  const [flagFile, setFlagFile] = useState<FileId>('prod')
  const [unique, setUnique] = useState(false)
  const all = files(unique)

  const loaded: FileId[] = mode === 'default' ? ['home'] : mode === 'flag' ? [flagFile] : order

  // The first file to set a value or map key wins, and a winning entry is never merged with a later one.
  const merged: Record<Section, Row[]> = { clusters: [], users: [], contexts: [] }
  const winner: Record<Section, Map<string, FileId>> = { clusters: new Map(), users: new Map(), contexts: new Map() }
  for (const id of loaded) {
    for (const section of SECTIONS) {
      for (const entry of all[id][section]) {
        const first = winner[section].get(entry.name)
        if (first) merged[section].push({ ...entry, from: id, shadowedBy: first })
        else {
          winner[section].set(entry.name, id)
          merged[section].push({ ...entry, from: id })
        }
      }
    }
  }
  const currentFrom = loaded.find((id) => all[id].currentContext)
  const current = currentFrom ? all[currentFrom].currentContext : undefined

  // A context whose user now comes from a different file sends that file's credentials to its cluster.
  const mismatches = merged.contexts
    .filter((c) => !c.shadowedBy)
    .map((c) => ({ ctx: c, userFrom: winner.users.get(c.user!) }))
    .filter((m) => m.userFrom && m.userFrom !== m.ctx.from)

  const move = (id: FileId, by: -1 | 1) =>
    setOrder((list) => {
      const i = list.indexOf(id)
      const j = i + by
      if (j < 0 || j >= list.length) return list
      const next = [...list]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  const writesTo = currentFrom ?? loaded[0]
  const short = (id: FileId) => all[id].path.split('/').pop()

  const commandLine =
    mode === 'default' ? 'kubectl config view' : mode === 'flag' ? `kubectl config view --kubeconfig ${all[flagFile].path}` : `KUBECONFIG=${order.map((id) => all[id].path).join(':')} kubectl config view`

  return (
    <div className="dg tl">
      <div className="tl-kc-control">
        <span className="dg-caption">How kubectl loads its config</span>
        <span className="tl-chips" role="radiogroup" aria-label="Loading mode">
          {(
            [
              ['default', 'default file'],
              ['env', 'KUBECONFIG'],
              ['flag', '--kubeconfig'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'is-on' : undefined} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </span>
      </div>

      <div className="tl-term tl-term--prompt tl-wrap">
        <span className="tl-dollar">$</span> {commandLine}
      </div>

      <div className="tl-mg">
        <div className="tl-mg-files">
          <div className="dg-caption">{mode === 'env' ? 'Files, in KUBECONFIG order' : 'Files'}</div>
          <LayoutGroup>
            {(mode === 'env' ? order : (['home', 'prod', 'staging'] as FileId[])).map((id, i) => {
              const f = all[id]
              const isLoaded = loaded.includes(id)
              return (
                <motion.div key={id} layout transition={{ type: 'spring', stiffness: 380, damping: 34 }} className={`tl-mg-file${isLoaded ? '' : ' is-unloaded'}`} style={{ '--tl-file': f.color } as CSSProperties}>
                  <div className="tl-mg-file-head">
                    {mode === 'env' && <span className="tl-mg-rank">{i + 1}</span>}
                    <span className="tl-mg-path">{f.path}</span>
                    {mode === 'env' && (
                      <span className="tl-mg-move">
                        <button type="button" aria-label={`Move ${f.path} earlier`} disabled={i === 0} onClick={() => move(id, -1)}>
                          ↑
                        </button>
                        <button type="button" aria-label={`Move ${f.path} later`} disabled={i === order.length - 1} onClick={() => move(id, 1)}>
                          ↓
                        </button>
                      </span>
                    )}
                    {mode === 'flag' && (
                      <button type="button" className={`tl-mg-pick${flagFile === id ? ' is-on' : ''}`} onClick={() => setFlagFile(id)}>
                        {flagFile === id ? 'chosen' : 'choose'}
                      </button>
                    )}
                    {mode === 'default' && !isLoaded && <span className="tl-mg-skip">not read</span>}
                  </div>
                  <ul>
                    {f.currentContext && <li>current-context: {f.currentContext}</li>}
                    {SECTIONS.map((s) =>
                      f[s].map((e) => (
                        <li key={s + e.name}>
                          {s.slice(0, -1)}: <b>{e.name}</b>
                        </li>
                      )),
                    )}
                  </ul>
                </motion.div>
              )
            })}
          </LayoutGroup>
        </div>

        <div className="tl-mg-result">
          <div className="dg-caption">What kubectl sees</div>
          <div className="tl-mg-merged">
            <div className="tl-mg-section">
              <span className="tl-mg-key">current-context</span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={`${current}-${currentFrom}`} className="tl-mg-entry" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                  <span className="tl-mg-entry-main">
                    <b>{current ?? '""'}</b>
                    {currentFrom && <Badge file={all[currentFrom]} />}
                  </span>
                </motion.span>
              </AnimatePresence>
            </div>
            {SECTIONS.map((s) => (
              <div key={s} className="tl-mg-section">
                <span className="tl-mg-key">{s}</span>
                <AnimatePresence initial={false}>
                  {merged[s].map((r) => (
                    <motion.div
                      key={`${r.from}:${r.name}`}
                      layout
                      className={`tl-mg-entry${r.shadowedBy ? ' is-dropped' : ''}`}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <span className="tl-mg-entry-main">
                        <b>{r.name}</b> <span className="tl-mg-detail">{r.detail}</span>
                        <Badge file={all[r.from]} />
                      </span>
                      {r.shadowedBy && <span className="tl-mg-why">dropped: {short(r.shadowedBy)} already defines {r.name}</span>}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            ))}
          </div>

          <div className="tl-mg-notes" aria-live="polite">
            {mismatches.map((m) => (
              <p key={m.ctx.name} className="tl-mg-warn">
                Context <b>{m.ctx.name}</b> names user <b>{m.ctx.user}</b>, and the winning {m.ctx.user} comes from {short(m.userFrom!)}. kubectl will send {short(m.userFrom!)}’s credentials to the {m.ctx.cluster} cluster.
              </p>
            ))}
            {!mismatches.length && merged.users.some((u) => u.shadowedBy) === false && loaded.length > 1 && <p className="tl-mg-ok">No name is defined twice, so nothing is dropped.</p>}
            <p className="tl-mg-write">
              <code>kubectl config use-context</code> would write to <b>{all[writesTo].path}</b>
              {mode === 'env' ? (currentFrom ? ', the file that sets current-context.' : ', the first file in the list.') : '.'}
            </p>
          </div>
        </div>
      </div>

      <label className="dg-field dg-check">
        <input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} />
        <span>Give each file’s user a unique name</span>
      </label>
    </div>
  )
}

function Badge({ file }: { file: File }) {
  return (
    <span className="tl-mg-badge" style={{ '--tl-file': file.color } as CSSProperties}>
      {file.path.split('/').pop()}
    </span>
  )
}
