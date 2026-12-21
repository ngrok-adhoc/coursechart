import { useSyncExternalStore } from 'react'

/** Phones, in portrait or landscape. The compact media queries in styles.css use the same sizes. */
export const COMPACT = '(max-width: 640px), (max-height: 480px)'

const subscribe = (onChange: () => void) => {
  const query = matchMedia(COMPACT)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Whether the screen is phone sized, updated as it rotates or resizes. */
export const useCompact = () => useSyncExternalStore(subscribe, () => matchMedia(COMPACT).matches)
