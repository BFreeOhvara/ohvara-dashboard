import { useLayoutEffect, useRef, useState } from 'react'
// How wide something is, so a drawing in it can be made that wide.
export function useWidth(first) {
  const ref = useRef(null), [w, setW] = useState(first)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return undefined
    const read = () => setW(Math.max(240, Math.round(el.clientWidth))), o = new ResizeObserver(read)
    read(); o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, w]
}
