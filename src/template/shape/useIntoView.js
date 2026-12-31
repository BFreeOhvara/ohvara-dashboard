import { useEffect, useRef } from 'react'
// Somebody opened an address that names one part of a page: it scrolls there and gets a ring for a moment.
export function useIntoView(on) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current; if (!on || !el) return undefined
    const t = setTimeout(() => { el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.classList.add('is-named') }, 120), off = setTimeout(() => el.classList.remove('is-named'), 2600)
    return () => { clearTimeout(t); clearTimeout(off); el.classList.remove('is-named') }
  }, [on])
  return ref
}
