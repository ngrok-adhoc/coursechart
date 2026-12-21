import { useEffect, useRef, useState } from 'react'

/** Helpers for the small live line charts the resources figures draw in SVG, at the width they're shown. */

/**
 * Measures an element's width, so charts can draw in real pixels and keep their text legible on phones
 * instead of scaling the whole drawing down.
 */
export function useWidth<T extends Element>(fallback = 600) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(200, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

/** An SVG path through `values`, spread evenly across `width`, scaled so `max` touches the top. */
export function linePath(values: number[], max: number, height: number, slots: number, width: number) {
  const step = width / (slots - 1)
  const offset = slots - values.length
  return values.map((v, i) => `${i ? 'L' : 'M'}${((i + offset) * step).toFixed(1)},${yOf(v, max, height).toFixed(1)}`).join('')
}

/** The same path closed down to the baseline, for a filled area. */
export function areaPath(values: number[], max: number, height: number, slots: number, width: number) {
  if (!values.length) return ''
  const step = width / (slots - 1)
  const offset = slots - values.length
  return `${linePath(values, max, height, slots, width)}L${((slots - 1) * step).toFixed(1)},${height}L${(offset * step).toFixed(1)},${height}Z`
}

/** A filled band between two series, such as the CPU a container wanted but was throttled out of. */
export function bandPath(top: number[], bottom: number[], max: number, height: number, slots: number, width: number) {
  if (!top.length) return ''
  const step = width / (slots - 1)
  const offset = slots - top.length
  const up = top.map((v, i) => `${i ? 'L' : 'M'}${((i + offset) * step).toFixed(1)},${yOf(v, max, height).toFixed(1)}`).join('')
  const down = bottom
    .map((v, i) => [i, v] as const)
    .reverse()
    .map(([i, v]) => `L${((i + offset) * step).toFixed(1)},${yOf(v, max, height).toFixed(1)}`)
    .join('')
  return `${up}${down}Z`
}

/** The y position of `value` on a chart of `height` whose top is `max`. */
export function yOf(value: number, max: number, height: number) {
  return height - (Math.min(value, max) / max) * height
}

export function push<T>(list: T[], value: T, keep: number) {
  const next = [...list, value]
  return next.length > keep ? next.slice(next.length - keep) : next
}
