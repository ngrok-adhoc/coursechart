import { motion } from 'motion/react'
import { useEffect, useRef } from 'react'

export interface LogEntry {
  id: number
  at?: string
  text: string
  tone?: 'warn' | 'bad' | 'good'
}

/** A segmented control in the shared diagram style. */
export function Segment<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
  format = String,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  disabled?: (value: T) => boolean
  format?: (value: T) => string
}) {
  return (
    <div className="dg-field wl-field">
      <span>{label}</span>
      <span className="dg-segment" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o)}
            type="button"
            role="radio"
            aria-checked={o === value}
            className={o === value ? 'is-on' : undefined}
            disabled={disabled?.(o)}
            onClick={() => o !== value && onChange(o)}
          >
            {format(o)}
          </button>
        ))}
      </span>
    </div>
  )
}

/** A − value + control for small whole numbers. */
export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <div className="dg-field wl-field">
      <span>{label}</span>
      <span className="wl-stepper">
        <button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <output aria-live="polite">{value}</output>
        <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
      </span>
    </div>
  )
}

/** The newest-first event list under each figure, like `kubectl get events`. */
export function EventLog({ events, empty }: { events: LogEntry[]; empty?: string }) {
  return (
    <ol className="dg-events wl-events" aria-live="polite">
      {events.map((e) => (
        <motion.li key={e.id} className={e.tone ? `is-${e.tone}` : undefined} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
          {e.at !== undefined && <time>{e.at}</time>}
          <span>{e.text}</span>
        </motion.li>
      ))}
      {!events.length && empty && <li className="wl-muted">{empty}</li>}
    </ol>
  )
}

/** Calls `fn` every `ms` while `ms` is a number, always with the latest closure. */
export function useInterval(fn: () => void, ms: number | null) {
  const saved = useRef(fn)
  saved.current = fn
  useEffect(() => {
    if (ms === null) return
    const id = window.setInterval(() => saved.current(), ms)
    return () => window.clearInterval(id)
  }, [ms])
}

const ALPHABET = 'bcdfghjklmnpqrstvwxz2456789'

/** A random suffix in the style Kubernetes uses for generated names, such as `x2k4q`. */
export function suffix(length = 5) {
  let s = ''
  for (let i = 0; i < length; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return s
}

/** A stable hash in the same alphabet, so one pod template always gets the same pod-template-hash. */
export function templateHash(text: string, length = 10) {
  let h = 2166136261
  let s = ''
  for (let i = 0; i < length; i++) {
    for (const c of text + i) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
    s += ALPHABET[(h >>> 0) % ALPHABET.length]
  }
  return s
}
