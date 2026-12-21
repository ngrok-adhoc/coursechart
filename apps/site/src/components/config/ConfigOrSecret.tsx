import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Kind = 'ConfigMap' | 'Secret'

interface Item {
  what: string
  sample: string
  answer: Kind
  why: string
}

const items: Item[] = [
  { what: 'Log level', sample: 'LOG_LEVEL=debug', answer: 'ConfigMap', why: 'Nothing bad happens if someone reads it.' },
  { what: 'Database password', sample: 'DB_PASSWORD=…', answer: 'Secret', why: 'A credential. Type Opaque, or kubernetes.io/basic-auth with username and password keys.' },
  { what: 'Ingress certificate and key', sample: 'tls.crt + tls.key', answer: 'Secret', why: 'The private key is secret. Type kubernetes.io/tls, which requires both keys.' },
  { what: 'A CA bundle to trust', sample: 'ca.crt', answer: 'ConfigMap', why: 'Certificates are public. Every namespace already gets the cluster CA as the kube-root-ca.crt ConfigMap.' },
  { what: 'Registry login', sample: '.dockerconfigjson', answer: 'Secret', why: 'Type kubernetes.io/dockerconfigjson, which pods reference in imagePullSecrets.' },
  { what: 'Web server config', sample: 'nginx.conf', answer: 'ConfigMap', why: 'A whole file is fine as one key. Mount it as a volume.' },
  { what: 'Payment provider API key', sample: 'sk_live_…', answer: 'Secret', why: 'Anyone with it can spend money. Keep it in a Secret, or better, an external manager.' },
  { what: 'Address of another service', sample: 'PAYMENTS_URL=http://payments', answer: 'ConfigMap', why: 'An address isn’t a credential.' },
  { what: 'Git deploy key', sample: 'ssh-privatekey', answer: 'Secret', why: 'Type kubernetes.io/ssh-auth, which requires the ssh-privatekey key.' },
]

/**
 * Nine pieces of configuration to sort into ConfigMap or Secret, each with the reason and, for Secrets,
 * the built-in type that fits. Lessons use it as <ConfigOrSecret />.
 */
export function ConfigOrSecret() {
  const [picks, setPicks] = useState<Record<number, Kind>>({})
  const done = Object.keys(picks).length
  const right = Object.entries(picks).filter(([i, k]) => items[Number(i)].answer === k).length

  return (
    <div className="dg cs cs-sort">
      <div className="cs-bar">
        <span className="cs-score" aria-live="polite">
          {done === 0 ? 'Pick where each one belongs' : `${right} of ${done} right${done === items.length ? ' · all sorted' : ''}`}
        </span>
        <div className="dg-actions">
          <button type="button" className="is-quiet" onClick={() => setPicks({})} disabled={!done}>
            Reset
          </button>
        </div>
      </div>
      <ul className="cs-cards">
        {items.map((item, i) => {
          const pick = picks[i]
          const correct = pick === item.answer
          return (
            <motion.li key={item.what} layout className={`cs-card${pick ? (correct ? ' is-right' : ' is-wrong') : ''} is-${item.answer === 'Secret' ? 'secret' : 'config'}`}>
              <div className="cs-card-head">
                <b>{item.what}</b>
                <code>{item.sample}</code>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                {pick ? (
                  <motion.div key="answer" className="cs-answer" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
                    <span className="cs-tag">{item.answer}</span>
                    {!correct && <small className="cs-bad"> you said {pick}</small>} {item.why}
                  </motion.div>
                ) : (
                  <motion.div key="ask" className="cs-ask" exit={{ opacity: 0 }}>
                    {(['ConfigMap', 'Secret'] as Kind[]).map((k) => (
                      <button key={k} type="button" onClick={() => setPicks((p) => ({ ...p, [i]: k }))}>
                        {k}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.li>
          )
        })}
      </ul>
    </div>
  )
}
