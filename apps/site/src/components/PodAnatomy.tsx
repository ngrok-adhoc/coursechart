import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Mode = 'network' | 'storage' | 'clash'

const modes: { id: Mode; label: string; text: string }[] = [
  {
    id: 'network',
    label: 'Network',
    text: 'The pod has one IP. A client reaches web at 10.244.1.7:8080, and agent reaches the same process at localhost:8080, because both containers sit in one network namespace.',
  },
  {
    id: 'storage',
    label: 'Storage',
    text: 'Both containers mount the logs volume. web writes access.log into it and agent reads the same file and ships it elsewhere. Neither needs the network to share it.',
  },
  {
    id: 'clash',
    label: 'Port clash',
    text: 'Ports belong to the pod, not to each container. A third container that also listens on 8080 fails to start: the port is already taken by web.',
  },
]

const ACCENT = 'var(--cc-accent)'
const DIM = 'rgba(150,175,255,0.3)'
const RED = '#ff6b7d'

/** What the containers in a pod share: one IP and port space, and volumes. Lessons use it as <PodAnatomy />. */
export function PodAnatomy() {
  const [mode, setMode] = useState<Mode>('network')
  const current = modes.find((m) => m.id === mode)!
  const net = mode === 'network'
  const store = mode === 'storage'
  const clash = mode === 'clash'

  return (
    <div className="dg">
      <div className="dg-tabs" role="tablist" aria-label="What to show">
        {modes.map((m) => (
          <button key={m.id} type="button" role="tab" aria-selected={m.id === mode} className={m.id === mode ? 'is-on' : undefined} onClick={() => setMode(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <svg viewBox="0 0 640 290" className="dg-svg" role="img" aria-label={current.text}>
        <defs>
          <filter id="dg-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Client, outside the pod but inside the cluster network */}
        <g opacity={net ? 1 : 0.35} style={{ transition: 'opacity .4s' }}>
          <rect x="14" y="108" width="112" height="54" rx="10" fill="rgba(255,255,255,0.03)" stroke={DIM} />
          <text x="70" y="131" textAnchor="middle" className="dg-label">client</text>
          <text x="70" y="149" textAnchor="middle" className="dg-mono">10.244.3.2</text>
        </g>

        {/* Node */}
        <rect x="150" y="14" width="476" height="262" rx="18" fill="rgba(255,255,255,0.015)" stroke="rgba(150,175,255,0.16)" />
        <text x="168" y="36" className="dg-mono dg-faint">NODE · node-a</text>

        {/* Pod */}
        <rect x="172" y="48" width="436" height="212" rx="16" fill="rgba(106,168,255,0.04)" stroke={ACCENT} strokeDasharray="5 6" />
        <text x="190" y="72" className="dg-mono" fill={ACCENT}>
          POD web-7f9c
        </text>
        <motion.g animate={{ opacity: net || clash ? 1 : 0.45 }}>
          <rect x="470" y="58" width="124" height="22" rx="11" fill="rgba(106,168,255,0.14)" stroke={ACCENT} filter={net ? 'url(#dg-glow)' : undefined} />
          <text x="532" y="73" textAnchor="middle" className="dg-mono" fill="#fff">
            IP 10.244.1.7
          </text>
        </motion.g>
        {/* The pod's network interface */}
        <rect x="166" y="126" width="12" height="18" rx="3" fill={net ? ACCENT : DIM} />
        <text x="172" y="160" textAnchor="middle" className="dg-mono dg-faint">eth0</text>

        <Container x={210} y={92} name="web" port=":8080" lit={net || store} />
        <Container x={428} y={92} name="agent" port=":9090" lit={net || store} />

        {/* Shared volume */}
        <motion.g animate={{ opacity: store ? 1 : 0.4 }}>
          <rect x="210" y="200" width="200" height="44" rx="10" fill={store ? 'rgba(106,168,255,0.14)' : 'rgba(255,255,255,0.03)'} stroke={store ? ACCENT : DIM} filter={store ? 'url(#dg-glow)' : undefined} />
          <text x="226" y="219" className="dg-label">volume · logs</text>
          <text x="226" y="235" className="dg-mono dg-faint">mounted at /var/log/app</text>
        </motion.g>
        <path d="M262 156 V200 M488 156 V222 H410" fill="none" stroke={store ? ACCENT : DIM} strokeDasharray="3 4" opacity={clash ? 0 : 1} style={{ transition: 'opacity .3s' }} />

        {/* Network flows */}
        {net && (
          <>
            <path d="M126 135 H210" stroke={ACCENT} strokeWidth="1.5" opacity="0.5" />
            <path d="M362 124 H428" stroke={ACCENT} strokeWidth="1.5" opacity="0.5" strokeDasharray="4 4" />
            <text x="395" y="114" textAnchor="middle" className="dg-mono" fill={ACCENT}>
              localhost
            </text>
            <text x="148" y="126" textAnchor="middle" className="dg-mono dg-faint">:8080</text>
            <Packet key="in" xs={[126, 172, 210]} ys={[135, 135, 135]} delay={0} />
            <Packet key="local" xs={[428, 362]} ys={[124, 124]} delay={0.9} />
          </>
        )}

        {/* Storage flows */}
        {store && (
          <>
            <text x="270" y="186" className="dg-mono" fill={ACCENT}>
              write access.log
            </text>
            <text x="482" y="214" textAnchor="end" className="dg-mono" fill={ACCENT}>
              read
            </text>
            <Packet key="w" xs={[262, 262]} ys={[156, 200]} delay={0} />
            <Packet key="r" xs={[410, 488, 488]} ys={[222, 222, 156]} delay={0.8} />
          </>
        )}

        {/* A third container that wants the same port */}
        <AnimatePresence>
          {clash && (
            <motion.g key="debug" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.35 }}>
              <motion.rect
                x="424"
                y="196"
                width="176"
                height="52"
                rx="10"
                fill="rgba(255,107,125,0.1)"
                stroke={RED}
                animate={{ strokeOpacity: [1, 0.3, 1] }}
                transition={{ repeat: Infinity, duration: 1.2 }}
              />
              <text x="438" y="218" className="dg-label">
                debug <tspan className="dg-mono" fill={RED}>:8080</tspan>
              </text>
              <text x="438" y="236" className="dg-mono" fill={RED}>
                address already in use
              </text>
              <path d="M512 196 V174 H300 V158" fill="none" stroke={RED} strokeDasharray="3 4" />
              <text x="400" y="169" textAnchor="middle" className="dg-mono" fill={RED}>
                ✕
              </text>
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
      <AnimatePresence mode="wait">
        <motion.p key={mode} className="dg-note" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2 }}>
          {current.text}
        </motion.p>
      </AnimatePresence>
    </div>
  )
}

function Container({ x, y, name, port, lit }: { x: number; y: number; name: string; port: string; lit: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width="152" height="64" rx="12" fill={lit ? 'rgba(106,168,255,0.12)' : 'rgba(255,255,255,0.03)'} stroke={lit ? 'rgba(150,175,255,0.55)' : DIM} style={{ transition: 'all .4s' }} />
      <text x={x + 16} y={y + 27} className="dg-label">
        {name}
      </text>
      <text x={x + 16} y={y + 46} className="dg-mono dg-faint">
        container
      </text>
      <rect x={x + 96} y={y + 14} width="44" height="20" rx="6" fill="rgba(0,0,0,0.35)" stroke={DIM} />
      <text x={x + 118} y={y + 28} textAnchor="middle" className="dg-mono">
        {port}
      </text>
    </g>
  )
}

/** A dot that travels along a path of points, over and over. */
function Packet({ xs, ys, delay }: { xs: number[]; ys: number[]; delay: number }) {
  return (
    <motion.circle
      r="4.5"
      fill="#fff"
      filter="url(#dg-glow)"
      initial={{ cx: xs[0], cy: ys[0], opacity: 0 }}
      animate={{ cx: xs, cy: ys, opacity: [0, 1, 1, 0] }}
      transition={{ duration: 1.3, delay, repeat: Infinity, repeatDelay: 0.5, ease: 'easeInOut' }}
    />
  )
}
