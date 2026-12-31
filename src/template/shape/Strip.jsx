import { Suspense, lazy } from 'react'
import { useLocation } from 'react-router-dom'
import { LOOK, PEOPLE, asPerson, personAt, swap } from './look'
import '../lookBack1285.css'
import './strip.css'

const WhatsWhere = lazy(() => import('./WhatsWhere'))
const FIND = new URLSearchParams(window.location.search).get('find')

// P1293 — the line on top of the sample: Old / New goes to the same page in the other version, and "See it as" to the same page as somebody
// else. It isn't part of the design: it's how Brayden, the Tester and the Improver look at both. Plain links, so each one loads the page fresh.
// It uses the .l85 line's own rules, so every page, pop-up and phone screen already starts under it.
export default function Strip() {
  const { pathname, search } = useLocation(), at = personAt(pathname, search), who = LOOK !== 'new' && at === 'new' ? 'agent' : at, people = PEOPLE.filter(p => LOOK === 'new' || p.key !== 'new')
  return (
    <nav className="l85 st93" aria-label="Which version" data-strip={LOOK}>
      <span className="st93-two" role="group" aria-label="Version">
        {[['old', 'Old'], ['new', 'New']].map(([k, l]) => <a key={k} href={swap(pathname, search, k)} className={LOOK === k ? 'is-on' : ''} aria-current={LOOK === k ? 'true' : undefined} data-version={k}>{l}</a>)}
      </span>
      <Suspense fallback={<span className="st96-b">What’s where</span>}><WhatsWhere find={FIND} /></Suspense>
      <span className="st93-who" role="group" aria-label="See it as"><small>See it as</small>
        {people.map(p => <a key={p.key} href={asPerson(p.key, pathname, search)} className={who === p.key ? 'is-on' : ''} aria-current={who === p.key ? 'true' : undefined} data-as={p.key}>{p.label}</a>)}
      </span>
      <label className="st93-pick"><span className="sr-only">See it as</span>
        <select value={who} aria-label="See it as" onChange={e => window.location.assign(asPerson(e.target.value, pathname, search))}>{people.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
      </label>
      <small className="st93-note">Sample information</small>
    </nav>
  )
}
