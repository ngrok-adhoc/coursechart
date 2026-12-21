import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface Anchor {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Measures the centres of named elements inside a stage, so a figure can draw lines and fly packets between
 * HTML cards that reflow with the screen. Re-measures on resize, and for a moment after `watch` changes so lines
 * follow cards while they animate into place.
 */
export function useAnchors(watch: unknown) {
  const stage = useRef<HTMLDivElement>(null)
  const elements = useRef(new Map<string, HTMLElement>())
  const [anchors, setAnchors] = useState<Record<string, Anchor>>({})
  const last = useRef('')

  const measure = useCallback(() => {
    const root = stage.current
    if (!root) return
    const box = root.getBoundingClientRect()
    const next: Record<string, Anchor> = {}
    elements.current.forEach((el, key) => {
      const r = el.getBoundingClientRect()
      next[key] = { x: Math.round(r.left - box.left + r.width / 2), y: Math.round(r.top - box.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) }
    })
    const json = JSON.stringify(next)
    if (json !== last.current) {
      last.current = json
      setAnchors(next)
    }
  }, [])

  const anchor = useCallback(
    (key: string) => (el: HTMLElement | null) => {
      if (el) elements.current.set(key, el)
      else elements.current.delete(key)
    },
    [],
  )

  useEffect(() => {
    const root = stage.current
    if (!root) return
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [measure])

  useLayoutEffect(() => {
    measure()
    let frame = 0
    const until = performance.now() + 900
    const tick = () => {
      measure()
      if (performance.now() < until) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [watch, measure])

  return { stage, anchor, anchors }
}

/** A straight path between two anchors, trimmed so it starts and ends at the cards' edges instead of their centres. */
export function edgePath(a: Anchor | undefined, b: Anchor | undefined) {
  if (!a || !b) return ''
  const dx = b.x - a.x
  const dy = b.y - a.y
  const trim = (n: Anchor, sx: number, sy: number) => {
    const tx = sx === 0 ? Infinity : n.w / 2 / Math.abs(sx)
    const ty = sy === 0 ? Infinity : n.h / 2 / Math.abs(sy)
    return Math.min(tx, ty)
  }
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const s = trim(a, ux, uy)
  const e = trim(b, ux, uy)
  return `M${a.x + ux * s},${a.y + uy * s} L${b.x - ux * e},${b.y - uy * e}`
}
