import { useCallback, useState } from 'react'

/** Completed topic ids, saved in localStorage under `key`. */
export function useProgress(key: string) {
  const [completed, setCompleted] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })
  const toggle = useCallback(
    (id: string) =>
      setCompleted((previous) => {
        const next = new Set(previous)
        if (!next.delete(id)) next.add(id)
        localStorage.setItem(key, JSON.stringify([...next]))
        return next
      }),
    [key],
  )
  return { completed, toggle }
}
