import './p848.css'
import { Loader, PageWait } from '../components/shared/Loader'
import { isBooted } from '../lib/loader'

// P848 — the real portal's loading and error states, in the shell style. Sample data never shows either.
// P1026: one loader until the page is ready. The first time the portal opens, the full-screen loading screen covers
// the window (the header and menus stay hidden behind it) until the data is in, then the whole page comes up at once.
// P1236: after that the menus and the title stay, and a page that still has to wait shows the mark in the middle of the
// open space (PageWait), never the full-screen loader again.
export function DataLoading({ onRetry }) {
  return isBooted() ? <PageWait onRetry={onRetry} /> : <Loader hold />
}

export { PageError as DataError } from '../components/shared/PageError'

// A first-time empty page: what will show here and how the first one gets here.
export function FirstRun({ icon: Icon, title, sub, children }) {
  return (
    <section className="fx-tile dz-first">
      {Icon && <span className="dz-first-ic"><Icon size={20} aria-hidden="true" /></span>}
      <b>{title}</b>
      <span>{sub}</span>
      {children}
    </section>
  )
}
