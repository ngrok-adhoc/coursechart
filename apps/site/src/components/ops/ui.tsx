import { useEffect, useRef } from 'react'

/** A row of pill buttons where one is chosen, used to pick a scenario or command. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
  format = String,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  format?: (value: T) => string
}) {
  return (
    <div className="ops-chips" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={o === value} className={o === value ? 'is-on' : undefined} onClick={() => onChange(o)}>
          {format(o)}
        </button>
      ))}
    </div>
  )
}

/** A segmented control in the shared diagram style. */
export function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
  format = String,
}: {
  label: string
  value: T
  options: readonly T[]
  onChange: (value: T) => void
  format?: (value: T) => string
}) {
  return (
    <div className="dg-field ops-field">
      <span>{label}</span>
      <span className="dg-segment" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={o === value} className={o === value ? 'is-on' : undefined} onClick={() => o !== value && onChange(o)}>
            {format(o)}
          </button>
        ))}
      </span>
    </div>
  )
}

/** Calls `fn` after `ms` whenever `ms` is a number, always with the latest closure. */
export function useTimeout(fn: () => void, ms: number | null, deps: unknown[]) {
  const saved = useRef(fn)
  saved.current = fn
  useEffect(() => {
    if (ms === null) return
    const id = window.setTimeout(() => saved.current(), ms)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms, ...deps])
}

/** Formats seconds the way kubectl prints ages: 45s, 3m12s, 1h5m. */
export function age(seconds: number) {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 600) return `${Math.floor(s / 60)}m${s % 60 ? `${s % 60}s` : ''}`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  const m = Math.floor((s % 3600) / 60)
  return `${Math.floor(s / 3600)}h${m ? `${m}m` : ''}`
}
