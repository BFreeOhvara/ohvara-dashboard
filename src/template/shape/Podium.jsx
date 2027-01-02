import { Crown } from 'lucide-react'
import { ap } from '../../lib/team1120'
import { initials } from '../kit'

// P1302 — the first three on steps, like it was (Team1183.jsx): the second left, the first in the middle and tallest with the crown, the third right, each step
// its own color. Only people who sold stand on it, so with one or two sellers there are one or two steps (split.js).
export function Podium({ stand, onOpen = null }) {
  if (!stand.length) return null
  const B = onOpen ? 'button' : 'div'
  return (
    <ol className={`nw-pod is-${stand.length}`} aria-label="The first three">
      {stand.map(a => (
        <li key={a.agent_id || a.id} className={`is-${a.rank}`} data-rank={a.rank}>
          <B {...(onOpen ? { type: 'button', onClick: () => onOpen(a), 'aria-label': `Open ${a.name}` } : {})}>
            <span className="nw-pod-av" aria-hidden="true">{a.rank === 1 && <Crown size={26} className="nw-crown" />}{initials(a.name)}</span>
            <b>{a.you ? 'You' : a.name}</b><span className="nw-pod-ap">{ap(a.ap)}</span>{a.sales > 0 && <small>{a.sales} {a.sales === 1 ? 'sale' : 'sales'}</small>}
            <i data-grow=""><span>{a.rank}</span></i>
          </B>
        </li>
      ))}
    </ol>
  )
}
