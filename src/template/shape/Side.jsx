import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { ChevronsUpDown, Search } from 'lucide-react'
import { OhvaraMark } from '../../components/ui/OhvaraMark'

export const Bird = ({ size = 26 }) => <OhvaraMark height={size} back="var(--sh-mark-back)" front="var(--sh-mark-front)" className="fx-mark" />

// Them: their picture or their initials, their name and what they are. It opens their own menu (Billing, the app, light or dark, sign out).
export function You({ name, two, photo = null, role, ...rest }) {
  return (
    <button type="button" className="nw-you" aria-label={`Your menu, ${name}`} aria-haspopup="menu" data-act="me" {...rest}>
      <i aria-hidden="true">{photo ? <img src={photo} alt="" /> : two}</i><span><b>{name}</b><small data-role>{role}</small></span><ChevronsUpDown size={16} aria-hidden="true" />
    </button>
  )
}

// P1299 — the left menu: Search, then the lines in three parts (useLines.js) with the light blue that slides to the page you're on, and them at the
// bottom. --at counts the lines above it and --hd the headings, so it lands on its line at every height. acts = what a line without a page opens.
export default function Side({ lines, lit, onSearch = null, searching = false, acts = {}, home = true, you }) {
  const at = lines.findIndex(l => l.k === lit), heads = lines.map((l, i) => !!l.part && l.part !== lines[i - 1]?.part), mark = <><Bird /><b>ohvara</b></>
  return (
    <aside className="nw-rail" aria-label="Menu">
      {home ? <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview">{mark}</Link> : <span className="nw-brand">{mark}</span>}
      {onSearch && <button type="button" className="nw-se" aria-label="Search" aria-haspopup="dialog" aria-expanded={searching} onClick={onSearch} data-act="search"><Search size={17} aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd></button>}
      <nav className="nw-lines" aria-label="Pages">
        <i className="nw-pill" aria-hidden="true" style={{ '--at': Math.max(0, at), '--hd': heads.slice(0, Math.max(0, at) + 1).filter(Boolean).length }} data-at={at} />
        {lines.map(({ k, to, act, icon: Icon, label, part, count, dot }, i) => {
          const inner = <><Icon size={19} aria-hidden="true" /><span>{label}</span>{dot && <i className="nw-dot" role="img" aria-label={dot} />}{count > 0 && <em className="nw-c">{count}</em>}</>
          return (
            <Fragment key={k}>
              {heads[i] && <h2>{part}</h2>}
              {to ? <Link to={to} className={`nw-n${lit === k ? ' is-on' : ''}`} aria-current={lit === k ? 'page' : undefined} data-tab={k}>{inner}</Link>
                : <button type="button" className="nw-n" aria-haspopup="dialog" onClick={acts[act]} data-tab={k}>{inner}</button>}
            </Fragment>
          )
        })}
      </nav>
      {you}
    </aside>
  )
}
