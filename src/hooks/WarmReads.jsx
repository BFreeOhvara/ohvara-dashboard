import { useEffect, useState } from 'react'
import { idle } from './useWarmTabs'

// The TanStack Query pages: mounting their hooks (`Reads`, which draws nothing) for a moment fills the same cache.
export function WarmReads({ ready, Reads }) {
  const [phase, setPhase] = useState('wait')
  useEffect(() => {
    if (!ready) return undefined
    let t = 0
    const stop = idle(() => { setPhase('on'); t = setTimeout(() => setPhase('done'), 15000) })
    return () => { stop(); clearTimeout(t) }
  }, [ready])
  return phase === 'on' ? <Reads /> : null
}
