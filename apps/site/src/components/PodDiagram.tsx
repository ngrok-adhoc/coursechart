import { motion } from 'motion/react'

/** A pod as a shared network namespace holding two containers. Lessons use it as <PodDiagram />. */
export function PodDiagram() {
  return (
    <svg viewBox="0 0 360 150" style={{ width: '100%', margin: '12px 0' }} role="img" aria-label="A pod holding an app container and a sidecar that share one IP and a volume">
      <motion.rect x="8" y="8" width="344" height="134" rx="16" fill="none" stroke="var(--cc-accent)" strokeDasharray="5 6"
        initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2 }} />
      <text x="24" y="30" fill="var(--cc-accent)" fontFamily="var(--cc-mono)" fontSize="11">POD · 10.244.1.7</text>
      {[{ x: 28, label: 'app' }, { x: 196, label: 'sidecar' }].map((c, i) => (
        <motion.g key={c.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 + i * 0.2 }}>
          <rect x={c.x} y="44" width="136" height="52" rx="10" fill="rgba(106,168,255,0.12)" stroke="rgba(150,175,255,0.35)" />
          <text x={c.x + 68} y="75" textAnchor="middle" fill="#e6ecff" fontSize="13">{c.label}</text>
        </motion.g>
      ))}
      <motion.path d="M164 70 H196" stroke="#fff" strokeWidth="2" strokeDasharray="3 5"
        animate={{ strokeDashoffset: [0, -16] }} transition={{ repeat: Infinity, duration: 0.8, ease: 'linear' }} />
      <text x="180" y="124" textAnchor="middle" fill="#8b95b8" fontSize="11">localhost · shared volume</text>
    </svg>
  )
}
