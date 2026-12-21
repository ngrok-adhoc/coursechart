import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useReducer } from 'react'

interface Ready {
  status: 'True' | 'False' | 'Unknown'
  reason: string
}
interface Db {
  generation: number
  version: number
  finalizers: string[]
  deleting: boolean
  observedGeneration?: number
  ready?: Ready
}
interface Children {
  secret: boolean
  service: boolean
  sts: number | null
}
interface LogLine {
  id: number
  text: string
  who: 'you' | 'operator' | 'gc'
}
interface State {
  db: Db | null
  children: Children
  running: boolean
  log: LogLine[]
  /** The operator's last action, shown in its card. */
  doing: string
}

type Action = { type: 'tick' } | { type: 'apply' } | { type: 'upgrade' } | { type: 'delete' } | { type: 'kill-service' } | { type: 'toggle' } | { type: 'reset' }

const FINALIZER = 'example.com/backup'
const TICK_MS = 1000

const initial = (): State => ({ db: null, children: { secret: false, service: false, sts: null }, running: true, log: [], doing: 'watching Databases' })

function say(s: State, who: LogLine['who'], text: string): LogLine[] {
  return [{ id: (s.log[0]?.id ?? 0) + 1, who, text }, ...s.log].slice(0, 5)
}

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'reset':
      return initial()
    case 'toggle':
      return { ...s, running: !s.running, doing: s.running ? 'stopped' : 'watching Databases', log: say(s, 'you', s.running ? 'Scaled the operator Deployment to 0.' : 'Started the operator again.') }
    case 'apply':
      if (s.db) return s
      return { ...s, db: { generation: 1, version: 16, finalizers: [], deleting: false }, log: say(s, 'you', 'kubectl apply -f orders.yaml: database.example.com/orders created') }
    case 'upgrade':
      if (!s.db || s.db.deleting) return s
      return { ...s, db: { ...s.db, version: s.db.version + 1, generation: s.db.generation + 1 }, log: say(s, 'you', `Set spec.version to ${s.db.version + 1}. generation ${s.db.generation + 1}.`) }
    case 'kill-service':
      if (!s.children.service) return s
      return { ...s, children: { ...s.children, service: false }, log: say(s, 'you', 'kubectl delete service orders-db') }
    case 'delete':
      if (!s.db || s.db.deleting) return s
      return {
        ...s,
        db: s.db.finalizers.length ? { ...s.db, deleting: true } : null,
        log: say(s, 'you', s.db.finalizers.length ? `kubectl delete database orders: Terminating, ${FINALIZER} still listed` : 'kubectl delete database orders: deleted'),
      }
    case 'tick': {
      const { db, children } = s
      // The garbage collector is part of Kubernetes, not the operator: it runs either way.
      if (!db && (children.secret || children.service || children.sts !== null)) {
        const next = children.sts !== null ? { ...children, sts: null } : children.service ? { ...children, service: false } : { ...children, secret: false }
        const what = children.sts !== null ? 'StatefulSet' : children.service ? 'Service' : 'Secret'
        return { ...s, children: next, log: say(s, 'gc', `Owner orders is gone: deleted ${what} orders-db.`) }
      }
      if (!s.running || !db) return s
      const act = (doing: string, patch: Partial<State>, text = doing) => ({ ...s, ...patch, doing, log: say(s, 'operator', text) })
      if (db.deleting) {
        if (db.ready?.reason !== 'BackingUp') return act('taking a final backup', { db: { ...db, ready: { status: 'False', reason: 'BackingUp' } } }, 'Database is being deleted: taking a final backup first.')
        return act('removed its finalizer', { db: null }, `Backup stored. Removed ${FINALIZER}, so the Database can go.`)
      }
      if (!db.finalizers.length) return act('added its finalizer', { db: { ...db, finalizers: [FINALIZER], ready: { status: 'Unknown', reason: 'Reconciling' } } }, `New Database orders. Added finalizer ${FINALIZER}.`)
      if (!children.secret) return act('created Secret', { children: { ...children, secret: true } }, 'Created Secret orders-db-credentials.')
      if (!children.service) return act('created Service', { children: { ...children, service: true } }, 'Service orders-db missing: created it.')
      if (children.sts === null) return act('created StatefulSet', { children: { ...children, sts: db.version } }, `Created StatefulSet orders-db running postgres:${db.version}.`)
      if (children.sts !== db.version) {
        if (db.ready?.reason !== 'Upgrading')
          return act('upgrading', { db: { ...db, observedGeneration: db.generation, ready: { status: 'False', reason: 'Upgrading' } } }, `spec.version is ${db.version}, running ${children.sts}: starting the upgrade.`)
        return act('rolled the StatefulSet', { children: { ...children, sts: db.version } }, `Rolled StatefulSet orders-db to postgres:${db.version}.`)
      }
      if (db.ready?.status !== 'True' || db.observedGeneration !== db.generation)
        return act('reported Ready', { db: { ...db, observedGeneration: db.generation, ready: { status: 'True', reason: 'ReplicasReady' } } }, 'Everything matches the spec. Set Ready=True.')
      return { ...s, doing: 'in sync, watching' }
    }
  }
}

function Child({ kind, name, on, detail }: { kind: string; name: string; on: boolean; detail?: string }) {
  return (
    <motion.div className={`op-child${on ? ' is-on' : ''}`} animate={{ opacity: on ? 1 : 0.4 }}>
      <div className="ot-head">
        <span className="ot-kind">{kind}</span>
        <span>{on ? '' : 'missing'}</span>
      </div>
      <div className="ot-name">{name}</div>
      {on && (
        <div className="ot-meta">
          <div>
            <span>owner</span>Database orders
          </div>
          {detail && <div className="op-detail">{detail}</div>}
        </div>
      )}
    </motion.div>
  )
}

/**
 * A Database custom resource and the operator that acts on it. Create it, upgrade it, break it,
 * stop the operator, and delete it through its finalizer. Lessons use it as <OperatorDemo />.
 */
export function OperatorDemo() {
  const [s, dispatch] = useReducer(reduce, undefined, initial)
  useEffect(() => {
    const t = window.setInterval(() => dispatch({ type: 'tick' }), TICK_MS)
    return () => window.clearInterval(t)
  }, [])
  const { db, children } = s
  const stale = db && db.observedGeneration !== db.generation

  return (
    <div className="dg ax op">
      <div className="op-grid">
        <div className={`ax-panel op-cr${db?.deleting ? ' is-deleting' : ''}${db ? '' : ' is-empty'}`}>
          <div className="ax-caption">
            Database <span>custom resource</span>
          </div>
          {db ? (
            <dl className="rl-fields op-fields">
              <dt>name</dt>
              <dd>orders</dd>
              <dt>spec.version</dt>
              <dd>
                <motion.span key={db.version} initial={{ color: 'var(--ax-you)' }} animate={{ color: 'var(--cc-text)' }} transition={{ duration: 1.4 }}>
                  {db.version}
                </motion.span>
              </dd>
              <dt>generation</dt>
              <dd>{db.generation}</dd>
              <dt>finalizers</dt>
              <dd className="op-fin">{db.finalizers.length ? db.finalizers.join(', ') : '[]'}</dd>
              {db.deleting && (
                <>
                  <dt>deletionTimestamp</dt>
                  <dd className="is-warn">set</dd>
                </>
              )}
              <dt>status.observedGeneration</dt>
              <dd className={stale ? 'is-warn' : undefined}>{db.observedGeneration ?? '–'}</dd>
              <dt>Ready</dt>
              <dd>
                {db.ready ? (
                  <span className={`op-ready is-${db.ready.status === 'True' ? 'good' : db.ready.status === 'False' ? 'bad' : 'unknown'}`}>
                    {db.ready.status} <small>{db.ready.reason}</small>
                  </span>
                ) : (
                  <span className="op-none">no status yet</span>
                )}
              </dd>
            </dl>
          ) : (
            <div className="op-none op-gap">No Database objects. Apply one.</div>
          )}
        </div>

        <div className={`ax-panel op-operator${s.running ? ' is-on' : ''}`}>
          <div className="ax-caption">
            operator <span>a Deployment you installed</span>
          </div>
          <div className="op-pulse" aria-hidden>
            <i />
          </div>
          <motion.div key={s.doing} className="op-doing" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
            {s.running ? s.doing : 'stopped'}
          </motion.div>
        </div>

        <div className="op-children">
          <Child kind="Secret" name="orders-db-credentials" on={children.secret} />
          <Child kind="Service" name="orders-db" on={children.service} />
          <Child kind="StatefulSet" name="orders-db" on={children.sts !== null} detail={`postgres:${children.sts}`} />
        </div>
      </div>

      <div className="dg-actions">
        <button type="button" onClick={() => dispatch({ type: 'apply' })} disabled={!!db}>
          Apply <small>orders.yaml</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'upgrade' })} disabled={!db || db.deleting}>
          Upgrade <small>version +1</small>
        </button>
        <button type="button" onClick={() => dispatch({ type: 'kill-service' })} disabled={!children.service}>
          Delete the Service
        </button>
        <button type="button" className="is-bad" onClick={() => dispatch({ type: 'delete' })} disabled={!db || db.deleting}>
          Delete the Database
        </button>
        <button type="button" onClick={() => dispatch({ type: 'toggle' })}>
          {s.running ? 'Stop the operator' : 'Start the operator'}
        </button>
        <button type="button" className="is-quiet" onClick={() => dispatch({ type: 'reset' })}>
          Reset
        </button>
      </div>

      <ol className="dg-events op-log" aria-live="polite">
        {s.log.length === 0 && <li className="ot-hint">Apply the Database to start.</li>}
        <AnimatePresence initial={false}>
          {s.log.map((l) => (
            <motion.li key={l.id} className={`who-${l.who}`} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              <time>{l.who === 'gc' ? 'GC' : l.who}</time>
              {l.text}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </div>
  )
}
