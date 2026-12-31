import { useSyncExternalStore } from 'react'

// P1293 — true below 1100 px (a phone, a tablet, half a window), where a second column has no room beside the first.
const mq = () => globalThis.window?.matchMedia?.('(max-width: 1099.98px)') || null
const subscribe = cb => { const m = mq(); m?.addEventListener('change', cb); return () => m?.removeEventListener('change', cb) }
export const useNarrow = () => useSyncExternalStore(subscribe, () => !!mq()?.matches, () => false)
