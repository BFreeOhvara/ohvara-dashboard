import { useContext, useMemo } from 'react'
import { UNSAFE_NavigationContext as Nav } from 'react-router-dom'
import { carry, changes } from './look'

// P1293 — every link, tab, redirect and Back in the sample keeps ?look= and who you are. It sits between the router and the browser's
// address, so no screen has to know about it, and a new link can't forget it.
const withLook = to => (typeof to === 'string' ? to.replace(/^([^?#]*)(\?[^#]*)?(#.*)?$/, (_, p, s, h) => p + carry(s) + (h || '')) : { ...to, search: carry(to.search) })
const same = href => { const u = new URL(href, window.location.href); return u.pathname + u.search + u.hash === window.location.pathname + window.location.search + window.location.hash }

export default function Carry({ children }) {
  const nav = useContext(Nav)
  const kept = useMemo(() => {
    const n = nav.navigator
    const go = how => (to, state, opts) => {
      const next = withLook(to), href = n.createHref(next)
      if (changes(new URL(href, window.location.href).search)) { window.location.assign(href); return undefined } // another person: load again
      return n[same(href) ? 'replace' : how](next, state, opts)
    }
    return { ...nav, navigator: { ...n, go: x => n.go(x), createHref: to => n.createHref(withLook(to)), encodeLocation: n.encodeLocation && (to => n.encodeLocation(withLook(to))), push: go('push'), replace: go('replace') } }
  }, [nav])
  return <Nav.Provider value={kept}>{children}</Nav.Provider>
}
