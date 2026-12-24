import { RefreshCw, CloudOff } from 'lucide-react'
import '../../template/p848.css'

// The normal "We couldn't load this page" (P848). P1236: also what a wait turns into after about ten seconds
// (Loader.jsx LogoWait); `part` = one tab, card or drawer rather than the whole page. `sub` = its own second line.
export function PageError({ onRetry, part = false, sub = null }) {
  const card = (
    <section className={`${part ? '' : 'fx-tile '}dz-err${part ? ' is-part' : ''}`} role="alert">
      <CloudOff size={22} aria-hidden="true" />
      <b>We couldn{'’'}t load this {part ? 'part' : 'page'}</b>
      <span>{sub ? sub : part ? 'Check your connection and try again.' : 'Your data is safe. Check your connection and try again. If it keeps happening, message the team from Help.'}</span>
      <button type="button" className="tp-primary fx-accent" onClick={onRetry}><RefreshCw size={15} />Try again</button>
    </section>
  )
  return part ? card : <div className="tp-page fx-page">{card}</div>
}
