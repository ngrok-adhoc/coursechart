import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { edgePath, useAnchors } from './serviceAnchors'

type Target = '8080' | 'http'

interface Pod {
  key: string
  slot: number
  version: 1 | 2
  ip: string
}

interface Packet {
  id: number
  pod: string
  ok: boolean
}

const LISTEN = { 1: 8080, 2: 9090 } as const
const SEND_MS = 600

const v1 = (slot: number): Pod => ({ key: `v1-${slot}`, slot, version: 1, ip: `10.244.${(slot % 2) + 1}.${11 + slot * 6}` })
const v2 = (slot: number, n: number): Pod => ({ key: `v2-${slot}-${n}`, slot, version: 2, ip: `10.244.${((slot + 1) % 2) + 1}.${40 + slot * 9 + (n % 5)}` })

/**
 * Port, targetPort and containerPort, and why named ports help: roll out a version that moves the app to a new
 * port and compare a numbered targetPort with a named one. Lessons use it as <ServicePorts />.
 */
export function ServicePorts() {
  const [target, setTarget] = useState<Target>('8080')
  const [pods, setPods] = useState<Pod[]>(() => [0, 1, 2].map(v1))
  const [packets, setPackets] = useState<Packet[]>([])
  const [tally, setTally] = useState({ ok: 0, refused: 0 })
  const [rolling, setRolling] = useState(false)
  const rollouts = useRef(0)
  const nextPacket = useRef(0)
  const timers = useRef<number[]>([])
  const live = useRef({ pods, target })
  live.current = { pods, target }
  const { stage, anchor, anchors } = useAnchors(pods.map((p) => p.key).join() + target)

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const endpointPort = (p: Pod, t: Target) => (t === 'http' ? LISTEN[p.version] : 8080)

  useEffect(() => {
    const id = window.setInterval(() => {
      const { pods, target } = live.current
      const pod = pods[Math.floor(Math.random() * pods.length)]
      setPackets((list) => [...list.slice(-8), { id: nextPacket.current++, pod: pod.key, ok: endpointPort(pod, target) === LISTEN[pod.version] }])
    }, SEND_MS)
    return () => clearInterval(id)
  }, [])

  const arrive = (packet: Packet) => {
    setPackets((list) => list.filter((p) => p.id !== packet.id))
    setTally((t) => (packet.ok ? { ...t, ok: t.ok + 1 } : { ...t, refused: t.refused + 1 }))
  }

  const roll = (version: 1 | 2) => {
    timers.current.forEach(clearTimeout)
    timers.current = []
    setRolling(true)
    const n = ++rollouts.current
    ;[0, 1, 2].forEach((slot, i) =>
      timers.current.push(
        window.setTimeout(() => {
          setPods((list) => list.map((p) => (p.slot === slot ? (version === 2 ? v2(slot, n) : v1(slot)) : p)))
          if (i === 2) setRolling(false)
        }, 900 + i * 1400),
      ),
    )
  }

  const pickTarget = (t: Target) => {
    setTarget(t)
    setTally({ ok: 0, refused: 0 })
  }

  const onV2 = pods.some((p) => p.version === 2)
  const allV2 = pods.every((p) => p.version === 2)
  const slices = Object.entries(
    pods.reduce<Record<number, Pod[]>>((acc, p) => {
      const port = endpointPort(p, target)
      ;(acc[port] ??= []).push(p)
      return acc
    }, {}),
  )

  const note =
    target === '8080'
      ? onV2
        ? 'targetPort: 8080 is a fixed number. v2 pods listen on 9090, so traffic sent to them on 8080 is refused.'
        : 'targetPort: 8080 works while every pod listens on 8080. Now roll out v2, which listens on 9090.'
      : onV2
        ? 'targetPort: http is looked up in each pod. v1 pods say 8080 and v2 pods say 9090, so every request lands on a listening port.'
        : 'targetPort: http means “the port each pod named http”. Roll out v2 and watch the endpoints follow.'

  const client = anchors.client
  const service = anchors.service

  return (
    <div className="dg sv">
      <div className="dg-controls">
        <label className="dg-field">
          <span>targetPort</span>
          <span className="dg-segment" role="radiogroup" aria-label="Service targetPort">
            {(['8080', 'http'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={t === target} className={t === target ? 'is-on' : undefined} onClick={() => pickTarget(t)}>
                {t}
              </button>
            ))}
          </span>
        </label>
      </div>

      <div className="sv-stage" ref={stage}>
        <svg className="sv-wires" aria-hidden>
          <path d={edgePath(client, service)} className="sv-wire is-live" />
          {pods.map((p) => (
            <path key={p.key} d={edgePath(service, anchors[`pod-${p.slot}`])} className={`sv-wire ${endpointPort(p, target) === LISTEN[p.version] ? 'is-live' : 'is-bad'}`} />
          ))}
        </svg>

        <div className="sv-flow">
          <div className="sv-card sv-client" ref={anchor('client')}>
            <div className="sv-kicker">client pod</div>
            <div className="sv-title">frontend</div>
            <code className="sv-call">GET http://web:80</code>
          </div>

          <div className="sv-card sv-service" ref={anchor('service')}>
            <div className="sv-kicker">service web</div>
            <dl className="sv-facts sp-facts">
              <dt>port</dt>
              <dd className="sp-port">80</dd>
              <dt>targetPort</dt>
              <dd className="sp-target">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.span key={target} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}>
                    {target}
                  </motion.span>
                </AnimatePresence>
              </dd>
            </dl>
            <div className="sp-tally">
              <span className="sv-chip is-good">{tally.ok} ok</span>
              <span className={`sv-chip ${tally.refused ? 'is-bad' : ''}`}>{tally.refused} refused</span>
            </div>
          </div>

          <div className="sv-pods">
            {[0, 1, 2].map((slot) => {
              const p = pods.find((x) => x.slot === slot)!
              const port = endpointPort(p, target)
              const ok = port === LISTEN[p.version]
              return (
                <div key={slot} className="sp-slot" ref={anchor(`pod-${slot}`)}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div
                      key={p.key}
                      className={`sv-pod${ok ? '' : ' is-unready'}`}
                      initial={{ opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8, filter: 'grayscale(1)' }}
                      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <div className="sv-pod-name">web v{p.version}</div>
                      <div className="sv-pod-ip">{p.ip}</div>
                      <div className="sp-port-row">
                        <span>containerPort</span>
                        <b className={target === 'http' ? 'is-on' : undefined}>
                          {LISTEN[p.version]} <i>http</i>
                        </b>
                      </div>
                      <div className={`sp-port-row ${ok ? 'is-good' : 'is-bad'}`}>
                        <span>gets traffic on</span>
                        <b>{port}</b>
                      </div>
                    </motion.div>
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </div>

        {client &&
          service &&
          packets.map((packet) => {
            const slot = pods.find((p) => p.key === packet.pod)?.slot
            const pod = slot === undefined ? undefined : anchors[`pod-${slot}`]
            if (!pod) return null
            return (
              <motion.span
                key={packet.id}
                className={`sv-packet${packet.ok ? '' : ' is-bad'}`}
                initial={{ x: client.x, y: client.y, opacity: 0.3, scale: 0.7 }}
                animate={{ x: [client.x, service.x, pod.x], y: [client.y, service.y, pod.y], opacity: packet.ok ? [0.3, 1, 1] : [0.3, 1, 0], scale: packet.ok ? [0.7, 1, 1] : [0.7, 1, 2.6] }}
                transition={{ duration: 0.95, ease: 'easeInOut', times: [0, 0.45, 1] }}
                onAnimationComplete={() => arrive(packet)}
              />
            )
          })}
      </div>

      <div className="sv-slice" aria-live="polite">
        <div className="dg-caption">EndpointSlices for web</div>
        <table>
          <thead>
            <tr>
              <th>slice</th>
              <th>port</th>
              <th>endpoints</th>
            </tr>
          </thead>
          <tbody>
            {slices.map(([port, list]) => (
              <tr key={port}>
                <td>web-{port === '8080' ? 'k7d2x' : 'q4n9s'}</td>
                <td>{target === 'http' ? `http ${port}` : port}</td>
                <td className="sp-addresses">
                  {list.map((p) => (
                    <span key={p.key} className={`sv-chip ${port === String(LISTEN[p.version]) ? 'is-good' : 'is-bad'}`}>
                      {p.ip}
                    </span>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="dg-note">{note}</p>

      <div className="dg-actions">
        <button type="button" disabled={rolling || allV2} onClick={() => roll(2)}>
          Roll out v2 <small>listens on 9090</small>
        </button>
        <button type="button" className="is-quiet" disabled={rolling || !onV2} onClick={() => roll(1)}>
          Roll back to v1
        </button>
      </div>
    </div>
  )
}
