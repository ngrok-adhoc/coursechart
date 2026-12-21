import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'
import { useInterval } from '../workloads/ui'

interface Req {
  id: number
  to: 'v1' | 'v2'
  tester: boolean
}

/**
 * An HTTPRoute that splits traffic between two versions by weight, with a header match that always sends testers to
 * v2. Requests stream through the Gateway and the observed split is counted. Lessons use it as <RouteSplit />.
 */
export function RouteSplit() {
  const [weight, setWeight] = useState(10)
  const [header, setHeader] = useState(true)
  const [playing, setPlaying] = useState(true)
  const [flying, setFlying] = useState<Req[]>([])
  const [counts, setCounts] = useState({ v1: 0, v2: 0, testers: 0 })
  const next = useRef(0)
  const { stage, anchor, anchors } = useAnchors(weight)

  useInterval(
    () => {
      const tester = header && Math.random() < 0.15
      const to = tester ? 'v2' : Math.random() * 100 < weight ? 'v2' : 'v1'
      const req = { id: ++next.current, to, tester } as Req
      setFlying((f) => [...f.slice(-14), req])
      setCounts((c) => ({ v1: c.v1 + (to === 'v1' ? 1 : 0), v2: c.v2 + (to === 'v2' && !tester ? 1 : 0), testers: c.testers + (tester ? 1 : 0) }))
    },
    playing ? 420 : null,
  )

  const changeWeight = (w: number) => {
    setWeight(w)
    setCounts({ v1: 0, v2: 0, testers: 0 })
  }
  const weighted = counts.v1 + counts.v2
  const share = weighted ? Math.round((counts.v2 / weighted) * 100) : 0
  const gw = anchors.gw
  const rows = (
    <>
      <span className="k">rules</span>:
      {header && (
        <>
          {'\n'}- <span className="k">matches</span>:{'\n'}  - <span className="k">headers</span>:{'\n'}    - <span className="k">name</span>: x-canary{'\n'}      <span className="k">value</span>: <span className="s">"true"</span>
          {'\n'}  <span className="k">backendRefs</span>:{'\n'}  - <span className="k">name</span>: web-v2{'\n'}    <span className="k">port</span>: <span className="n">80</span>
        </>
      )}
      {'\n'}- <span className="k">backendRefs</span>:{'\n'}  - <span className="k">name</span>: web-v1{'\n'}    <span className="k">port</span>: <span className="n">80</span>
      {'\n'}    <span className="k">weight</span>: <span className="n hl">{100 - weight}</span>
      {'\n'}  - <span className="k">name</span>: web-v2{'\n'}    <span className="k">port</span>: <span className="n">80</span>
      {'\n'}    <span className="k">weight</span>: <span className="n hl">{weight}</span>
    </>
  )

  return (
    <div className="dg tr rs">
      <div className="rs-controls">
        <label className="dg-field rs-slider">
          <span>web-v2 weight</span>
          <input type="range" min={0} max={100} step={5} value={weight} onChange={(e) => changeWeight(Number(e.target.value))} aria-valuetext={`${weight} percent to v2`} />
          <output>
            {100 - weight} / {weight}
          </output>
        </label>
        <label className="dg-field dg-check">
          <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
          match x-canary: true
        </label>
        <button type="button" className="rs-play" onClick={() => setPlaying((p) => !p)}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <div className="rs-main">
        <div className="rs-stage" ref={stage}>
          <svg className="tr-wires" aria-hidden>
            <path d={edgePath(anchors.users, anchors.gw)} className="tr-wire" />
            <path d={edgePath(anchors.gw, anchors.v1)} className={`tr-wire${weight === 100 ? ' is-off' : ''}`} />
            <path d={edgePath(anchors.gw, anchors.v2)} className={`tr-wire${weight === 0 && !header ? ' is-off' : ''}`} />
          </svg>
          <div className="rs-users" ref={anchor('users')}>
            <span className="tr-kicker">Clients</span>
            <code>shop.example.com</code>
          </div>
          <div className="rs-gw" ref={anchor('gw')}>
            <span className="tr-kicker">Gateway</span>
            <code>HTTPRoute web</code>
          </div>
          <div className="rs-backends">
            {(['v1', 'v2'] as const).map((v) => (
              <div key={v} className={`rs-backend is-${v}`} ref={anchor(v)}>
                <span className="tr-kicker">Service</span>
                <code>web-{v}</code>
                <div className="rs-bar">
                  <motion.i animate={{ width: `${v === 'v1' ? 100 - weight : weight}%` }} transition={{ type: 'spring', stiffness: 200, damping: 26 }} />
                </div>
              </div>
            ))}
          </div>
          <AnimatePresence>
            {gw &&
              anchors.users &&
              flying.map((r) => {
                const end = anchors[r.to]
                const start = anchors.users
                if (!end) return null
                return (
                  <motion.span
                    key={r.id}
                    className={`tr-dot${r.tester ? ' is-alt' : r.to === 'v2' ? ' is-good' : ''}`}
                    initial={{ x: start.x, y: start.y, opacity: 0, scale: 0.6 }}
                    animate={{ x: [start.x, gw.x, end.x], y: [start.y, gw.y, end.y], opacity: [0, 1, 1, 0], scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 1.2, ease: 'linear' }}
                    onAnimationComplete={() => setFlying((f) => f.filter((x) => x.id !== r.id))}
                  />
                )
              })}
          </AnimatePresence>
        </div>
        <pre className="tr-code rs-yaml">{rows}</pre>
      </div>

      <div className="rs-stats" aria-live="polite">
        <div className="tr-stat">
          <b>{weighted}</b>
          <small>weighted requests</small>
        </div>
        <div className="tr-stat">
          <b>{share}%</b>
          <small>of them went to v2 (target {weight}%)</small>
        </div>
        <div className="tr-stat rs-testers">
          <b>{counts.testers}</b>
          <small>tester requests, all to v2</small>
        </div>
      </div>
    </div>
  )
}
