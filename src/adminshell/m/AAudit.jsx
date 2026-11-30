import { useState } from 'react'
import { Search } from 'lucide-react'
import { useAdmAudit } from '../data'
import { SubPage, rise } from '../../template/m/AppKit'

// P1008 — the Audit log on the admin phone (Settings > Audit log on screens/Settings.jsx): same hook, the phone's look.
// Every admin action, newest first. Append-only: nobody can change or remove a row.
export function AAudit() {
  const { data: rows } = useAdmAudit()
  const [q, setQ] = useState('')
  const n = q.trim().toLowerCase()
  const list = rows.filter(r => !n || `${r.what} ${r.target} ${r.who}`.toLowerCase().includes(n))
  return (
    <SubPage title="Audit log" line="Every admin action, newest first" big>
      <label className="va-find ma-rise" style={rise(0)}><Search size={18} aria-hidden="true" /><input type="search" inputMode="search" enterKeyHint="search" placeholder="Search actions or people" aria-label="Search the log" value={q} onChange={e => setQ(e.target.value)} /></label>
      <p className="ma-hint">Append-only: nobody can change or remove a row. {rows.length} {rows.length === 1 ? 'entry' : 'entries'}.</p>
      <div className="ma-glass ma-list ma-rise" style={rise(1)}>
        {list.length === 0 && <p className="ma-empty">Nothing matches that.</p>}
        {list.map(r => (
          <div key={r.id} className="ma-row am-aud"><span className="ma-grow"><b>{r.what}</b><small>{r.target}</small><small>{r.at} · {r.who}</small></span></div>
        ))}
      </div>
    </SubPage>
  )
}
