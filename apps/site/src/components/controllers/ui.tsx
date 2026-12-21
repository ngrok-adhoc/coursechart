import { motion } from 'motion/react'

export interface LogLine {
  id: number
  text: string
  tone?: 'good' | 'warn' | 'bad'
}

/** Add a line to the top of a newest-first log, keeping the last few. */
export function pushLog(log: LogLine[], text: string, tone?: LogLine['tone'], keep = 5): LogLine[] {
  return [{ id: (log[0]?.id ?? 0) + 1, text, tone }, ...log].slice(0, keep)
}

export function Log({ lines }: { lines: LogLine[] }) {
  return (
    <ol className="dg-events ct-log" aria-live="polite">
      {lines.map((l) => (
        <motion.li key={l.id} className={l.tone ? `is-${l.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
          {l.text}
        </motion.li>
      ))}
    </ol>
  )
}
