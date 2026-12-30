import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useAdmAgents, useAdmIdleSignups, useAdmSource, PLANS } from './data'
import { chipsText, hasLeads, planLineOf, planPriceOf } from './products955'
import { IDLE_WORD } from './split1145'
import { BILL_WORD } from './words'
import { Chip } from '../template/kit'
import { usd } from '../template/motion'
import './account1285.css'

// P1285 — the "Ohvara account" part of a person's page in Our team (template/Person1244.jsx): what they buy and pay, how their week went and
// whether they can sign in. The same facts as an agent's own page on Agencies and Solo agents, so one tap on somebody shows all of it.
// actions(a) = this shell's buttons; more(a) = the switches and plan tools (computer), opened by hand so their reads wait until then.
const money = usd()
const M = v => <span className="tp-money">{v}</span>

function useAccountOf(who) {
  const { data: listed } = useAdmAgents()
  const { data: idle = [] } = useAdmIdleSignups()
  const real = useAdmSource() === 'real', id = who.agent?.agent_id
  const a = [...listed, ...idle].find(x => x.id === id)
  // The sample team and the sample agents are different people, so the sample borrows an agent's account.
  return a || (real || !listed.length ? null : { ...listed[Math.max(0, String(id).length) % listed.length], name: who.name })
}

function factsOf(a) {
  if (a.idle) return [['Bought', 'Nothing yet'], ['Signed up', a.joined || 'Recently'], ['Phone', a.phone], ['Email', a.email]]
  const leads = hasLeads(a), plan = planLineOf(a, PLANS), price = planPriceOf(a, PLANS), w = a.week || {}
  return [
    ['Buys', chipsText(a)],
    ['Plan', a.comped ? 'Comped' : price ? <>{plan.label === chipsText(a) ? '' : `${plan.label}, `}{M(money(price))} a month</> : plan.label],
    ['Next bill', a.billing.next], ['Card', a.billing.card || a.billing.method || 'None on file'],
    ...(leads ? [['Lead spend', a.paused ? 'Paused' : <>{M(money(a.spend))} a day</>], ['Live transfers', !a.active ? 'Booking only' : a.onDuty ? 'On, on duty now' : 'On, off duty now'],
      ['This week', `${w.in || 0} leads, ${w.booked || 0} booked`], ['Sold this week', String(w.sold || 0)]] : []),
    ['Phone', a.phone], ['Sign-in', a.access === false ? 'Turned off' : 'They can sign in'],
    ['Lives in', [a.city, a.state].filter(Boolean).join(', ')], ['Licensed in', (a.states || []).join(', ')], ['Joined', a.joined],
  ]
}

export default function Account({ who, actions, more = null }) {
  const [open, setOpen] = useState(false)
  const a = useAccountOf(who)
  if (!a) return null
  const [word, tone] = a.idle ? [IDLE_WORD, 'mute'] : BILL_WORD[a.billing.status] || BILL_WORD.current
  return (
    <section className="t23-sec ac85" aria-labelledby="ac85-h" data-account={a.id}>
      <h3 id="ac85-h">Ohvara account</h3>
      <p className="ac85-chips"><Chip tone={tone}>{word}</Chip>{a.paused && <Chip tone="warn">Leads paused</Chip>}</p>
      <dl className="fx-facts">{factsOf(a).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="ac85-acts">{actions(a)}</div>
      {more && <button type="button" className="t23-fold" aria-expanded={open} onClick={() => setOpen(!open)} data-account-more>Plan, access and leads<ChevronDown size={14} aria-hidden="true" /></button>}
      {more && open && <div className="ac85-more">{more(a)}</div>}
    </section>
  )
}
