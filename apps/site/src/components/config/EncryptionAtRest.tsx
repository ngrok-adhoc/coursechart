import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type ProviderId = 'identity' | 'aescbc' | 'secretbox' | 'kms'

const PROVIDERS: Record<ProviderId, { yaml: string[]; prefix: string; label: string }> = {
  identity: { yaml: ['- identity: {}'], prefix: '', label: 'identity' },
  aescbc: { yaml: ['- aescbc:', '    keys:', '      - name: key1', '        secret: <32 random bytes, base64>'], prefix: 'k8s:enc:aescbc:v1:key1:', label: 'aescbc' },
  secretbox: { yaml: ['- secretbox:', '    keys:', '      - name: key1', '        secret: <32 random bytes, base64>'], prefix: 'k8s:enc:secretbox:v1:key1:', label: 'secretbox' },
  kms: { yaml: ['- kms:', '    apiVersion: v2', '    name: cloud-kms', '    endpoint: unix:///var/run/kms.sock'], prefix: 'k8s:enc:kms:v2:cloud-kms:', label: 'kms v2' },
}
const ALL: ProviderId[] = ['identity', 'aescbc', 'secretbox', 'kms']

interface Stored {
  name: string
  value: string
  by: ProviderId
  /** Bumped on every write so the row flashes. */
  writes: number
}

const NAMES = ['db-password', 'api-token', 'tls-key', 'smtp-login', 'oauth-client', 'webhook-hmac', 'redis-auth', 's3-keys']
const VALUES = ['s3cr3t', 'tok_9f2a', '-----BEGIN', 'mailer:pw', 'cl-5521', 'hmac-77', 'r3d1s', 'AKIA…']

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))

const GLYPHS = [...'·•°¬ÓçÆ¼ø∂ß†¥¨ˆπ“‘«']

function noise(seed: string, length = 14) {
  let h = 2166136261
  let out = ''
  for (let i = 0; i < length; i++) {
    for (const c of seed + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
    out += GLYPHS[(h >>> 0) % GLYPHS.length]
  }
  return out
}

function initial() {
  return {
    providers: ['identity'] as ProviderId[],
    secrets: NAMES.slice(0, 3).map((name, i) => ({ name, value: VALUES[i], by: 'identity' as ProviderId, writes: 0 })),
    note: 'No encryption config: the API server uses identity and stores Secrets as they are.',
  }
}

/**
 * A live EncryptionConfiguration and what etcd holds for each Secret. Reorder or remove providers, write new
 * Secrets, and re-encrypt old ones with kubectl replace. Lessons use it as <EncryptionAtRest />.
 */
export function EncryptionAtRest() {
  const [state, setState] = useState(initial)
  const { providers, secrets, note } = state
  const first = providers[0]

  const readable = (s: Stored) => providers.includes(s.by)
  const write = (s: Stored): Stored => ({ ...s, by: first, writes: s.writes + 1 })

  const update = (next: Partial<typeof state>) => setState((s) => ({ ...s, ...next }))

  function makeFirst(id: ProviderId) {
    const list = [id, ...providers.filter((p) => p !== id)]
    update({ providers: list, note: id === 'identity' ? 'identity is first, so new writes are stored as plain text again.' : `${PROVIDERS[id].label} is first: every write from now on is encrypted with it. Existing data stays as it is.` })
  }
  function toggle(id: ProviderId) {
    if (providers.includes(id)) {
      if (providers.length === 1) return
      const list = providers.filter((p) => p !== id)
      const lost = secrets.filter((s) => s.by === id).length
      update({ providers: list, note: lost ? `Removed ${PROVIDERS[id].label}, but ${lost} Secret${lost > 1 ? 's are' : ' is'} still stored with it. Reads now fail until you put it back.` : `Removed ${PROVIDERS[id].label}. Nothing in etcd needed it.` })
    } else {
      update({ providers: [...providers, id], note: `Added ${PROVIDERS[id].label} at the end: it can read data, but only the first provider writes.` })
    }
  }
  function create() {
    if (secrets.length >= NAMES.length) return
    const i = secrets.length
    const s = { name: NAMES[i], value: VALUES[i], by: first, writes: 1 }
    update({ secrets: [...secrets, s], note: `Created ${s.name}. The first provider, ${PROVIDERS[first].label}, wrote it.` })
  }
  function replaceAll() {
    const failing = secrets.filter((s) => !readable(s))
    const next = secrets.map((s) => (readable(s) ? write(s) : s))
    update({
      secrets: next,
      note: failing.length
        ? `kubectl replace rewrote what it could read. ${failing.length} Secret${failing.length > 1 ? 's' : ''} couldn't be read, so couldn't be rewritten.`
        : `kubectl replace read every Secret and wrote it back unchanged, so all of them are now stored with ${PROVIDERS[first].label}.`,
    })
  }

  return (
    <div className="dg cs cs-ear">
      <div className="cs-ear-grid">
        <div className="cs-ear-config">
          <div className="cs-caption">Providers, in order</div>
          <ol className="cs-providers">
            <AnimatePresence initial={false}>
              {ALL.filter((p) => providers.includes(p))
                .sort((a, b) => providers.indexOf(a) - providers.indexOf(b))
                .map((id, i) => (
                  <motion.li key={id} layout className={`cs-provider${i === 0 ? ' is-first' : ''}${id === 'identity' ? ' is-identity' : ''}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}>
                    <b>{PROVIDERS[id].label}</b>
                    <small>{i === 0 ? (id === 'identity' ? 'writes plain text' : 'encrypts writes') : 'reads only'}</small>
                    <span className="cs-provider-actions">
                      {i > 0 && (
                        <button type="button" onClick={() => makeFirst(id)} aria-label={`Make ${PROVIDERS[id].label} first`}>
                          ↑ first
                        </button>
                      )}
                      <button type="button" onClick={() => toggle(id)} disabled={providers.length === 1} aria-label={`Remove ${PROVIDERS[id].label}`}>
                        ✕
                      </button>
                    </span>
                  </motion.li>
                ))}
            </AnimatePresence>
          </ol>
          <div className="cs-chips">
            {ALL.filter((p) => !providers.includes(p)).map((id) => (
              <button key={id} type="button" onClick={() => toggle(id)}>
                + {PROVIDERS[id].label}
              </button>
            ))}
          </div>
          <pre className="cs-panel cs-yaml">
            <code>
              {[
                'apiVersion: apiserver.config.k8s.io/v1',
                'kind: EncryptionConfiguration',
                'resources:',
                '  - resources:',
                '      - secrets',
                '    providers:',
                ...providers.flatMap((p) => PROVIDERS[p].yaml.map((l) => `      ${l}`)),
              ].join('\n')}
            </code>
          </pre>
        </div>

        <div className="cs-ear-etcd">
          <div className="cs-caption">
            etcd <span>what a backup would contain</span>
          </div>
          <ul className="cs-etcd">
            <AnimatePresence initial={false}>
              {secrets.map((s) => {
                const ok = readable(s)
                return (
                  <motion.li key={s.name} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={`cs-entry is-${s.by === 'identity' ? 'plain' : 'cipher'}${ok ? '' : ' is-broken'}`}>
                    <motion.div key={s.writes} className="cs-flash" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 0.9 }} aria-hidden />
                    <span className="cs-path">/registry/secrets/shop/{s.name}</span>
                    <code className="cs-bytes-line">{s.by === 'identity' ? <>…{s.value}…</> : <>{PROVIDERS[s.by].prefix}<i>{noise(s.name + s.writes + s.by)}</i></>}</code>
                    <span className="cs-get">
                      kubectl get → {ok ? <span className="cs-good">{b64(s.value)}</span> : <span className="cs-bad">error: no provider can read it</span>}
                    </span>
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={create} disabled={secrets.length >= NAMES.length}>
          Create a Secret
        </button>
        <button type="button" onClick={replaceAll}>
          Rewrite all <small>kubectl replace</small>
        </button>
        <button type="button" className="is-quiet" onClick={() => setState(initial())}>
          Reset
        </button>
      </div>
      <p className="dg-note" aria-live="polite">
        {note}
      </p>
    </div>
  )
}
