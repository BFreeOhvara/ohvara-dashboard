// P1255 — the desktop Help window's answers: a box to type in, then this person's questions in groups (useHelp1255.js).
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import { helpGroups, useHelp } from './useHelp1255'

export function HelpAnswers({ ask = null }) {
  const { list } = useHelp()
  const [q, setQ] = useState(''), [open, setOpen] = useState(ask)
  const box = useRef(null), ready = list.some(h => h.id === ask)
  // Opened from search: that answer, in view.
  useEffect(() => { if (ask && ready) box.current?.querySelector(`[data-help="${ask}"]`)?.scrollIntoView({ block: 'center' }) }, [ask, ready])
  const groups = helpGroups(list, q)
  return (
    <div className="fx-faq" ref={box}>
      <label className="fx-faq-find"><Search size={16} aria-hidden="true" /><input type="search" className="tp-input" placeholder="What do you need help with?" aria-label="Search help" value={q} onChange={e => setQ(e.target.value)} /></label>
      {groups.map(([title, rows]) => (
        <section key={title || 'found'} aria-label={title || 'Answers'}>
          {title && <h3>{title}</h3>}
          {rows.map(h => (
            <div key={h.id} className={`fx-faq-i${open === h.id ? ' is-open' : ''}`} data-help={h.id}>
              <button type="button" className="tp-bare" aria-expanded={open === h.id} onClick={() => setOpen(open === h.id ? null : h.id)}>{h.q}<ChevronDown size={16} aria-hidden="true" /></button>
              {open === h.id && <p>{h.a}</p>}
            </div>
          ))}
        </section>
      ))}
      {!groups.length && <p className="fx-faq-none">Nothing in Help for that yet. Message Ohvara support above and we’ll answer.</p>}
    </div>
  )
}
