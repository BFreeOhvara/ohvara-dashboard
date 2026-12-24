import { Check, ThumbsUp } from 'lucide-react'
import { STATUS } from '../lib/ideas1238'

// P1238 — inside Athena, Team Leaders only: this team's ideas and where each one is. Never another team's, and never what
// Brayden sees about other teams (the server doesn't send it).
const STEPS = ['Got it', 'Being built', 'Live']
export default function Ideas({ d, api, run, busy }) {
  return (
    <div className="a35-page">
      {!d.ideas.length && <p className="a35-none">Nothing here yet. Tell Athena what would make your day easier.</p>}
      <ul className="a38-list">{d.ideas.map(i => { const at = STEPS.indexOf(STATUS[i.status].leader); return (
        <li key={i.id} data-idea={i.id}>
          <b>{i.title}</b><small>{i.from}{i.wants > 1 ? ` · ${i.wants} of you want this` : ''}</small>
          {at >= 0 ? <ol className="a38-steps" aria-label={`Now: ${STEPS[at]}`}>{STEPS.map((s, n) => <li key={s} className={n < at ? 'is-past' : n === at ? 'is-now' : ''} aria-current={n === at ? 'step' : undefined}>{s}</li>)}</ol>
            : <p>{STATUS[i.status].leader}{i.say ? `: ${i.say}` : ''}</p>}
          {!i.mine && ['new', 'asked'].includes(i.status) && <button type="button" aria-pressed={!!i.me} disabled={!!busy} onClick={() => run(i.id, () => api.ideaWant(i.id, !i.me), false)}>{i.me ? <Check size={16} aria-hidden="true" /> : <ThumbsUp size={16} aria-hidden="true" />}{i.me ? 'You want this too' : 'I want this too'}</button>}
        </li>) })}</ul>
    </div>
  )
}
