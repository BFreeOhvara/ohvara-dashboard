import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { OhvaraMark } from '../../components/ui/OhvaraMark'

// P1298 — the left menu: Search, then the lines (useLines.js) with a white mark that slides to the page you're on.
export default function Side({ lines, lit, onSearch, searching }) {
  const at = lines.findIndex(l => l.k === lit)
  return (
    <aside className="nw-rail" aria-label="Menu">
      <Link to="/" className="nw-brand" aria-label="Ohvara, to Overview"><OhvaraMark height={26} back="currentColor" front="var(--nl-mark)" className="fx-mark" /><b>ohvara</b></Link>
      <button type="button" className="nw-se" aria-label="Search" aria-haspopup="dialog" aria-expanded={searching} onClick={onSearch} data-act="search"><Search size={17} aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd></button>
      <nav className="nw-lines" aria-label="Pages">
        <i className="nw-pill" aria-hidden="true" style={{ '--at': Math.max(0, at) }} data-at={at} />
        {lines.map(({ k, to, icon: Icon, label, count, dot }) => (
          <Link key={k} to={to} className={`nw-n${lit === k ? ' is-on' : ''}`} aria-current={lit === k ? 'page' : undefined} data-tab={k}>
            <Icon size={19} aria-hidden="true" /><span>{label}</span>{dot && <i className="nw-dot" role="img" aria-label={dot} />}{count > 0 && <em className="nw-c">{count}</em>}
          </Link>
        ))}
      </nav>
    </aside>
  )
}
