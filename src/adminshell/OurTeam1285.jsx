import { useEffect, useMemo } from 'react'
import { useAdmSource } from './data'
import { WhatsNew, WhatsNewWait } from './WhatsNew1285'
import { useWhatsNew } from './useWhatsNew1285'
import { DataProvider, adminTeamData } from '../template/data'
import { AdminTeam } from '../template/Team1159'
import { PersonKeeps } from '../template/Retention1270'
import { PersonPay } from '../template/PayAdmin1243'
import { SAMPLE_PAY_ADMIN } from '../template/paySample1243.js'
import { PAY_ADMIN } from '../hooks/payReal1243'
import { endLook } from '../lib/whatsNew1285.js'
import { isGone } from '../lib/personName.js'

// P1285 — Admin › Agents › Our team, computer and phone: what's new, then the Team Leaders' own page (template/Team1159.jsx) with the same
// numbers and the same buttons, saved as him. A person's drawer gets what only he has: how they keep their policies, their Ohvara account
// (account = the page's own way to draw it) and, under the pay every leader sees (P1286), their whole Pay page behind its reason. Nothing here is a
// second version of what a leader sees.
export default function OurTeam({ phone = false, account }) {
  const real = useAdmSource() === 'real', read = useWhatsNew(real), news = read.data
  useEffect(endLook, []) // back from a sample page
  const has = k => !!news && (news.on?.[k] || []).includes(news.ours)
  const deals = has('deals'), pay = has('pay')
  const team = useMemo(() => adminTeamData(real, { deals }), [real, deals])
  const extra = {
    keeps: (who, saving) => <PersonKeeps who={who} saving={saving} />,
    account: who => !isGone(who.agent) && account?.(who),
    pay: who => pay && !isGone(who.agent) && <PersonPay key={who.agent.agent_id} id={who.agent.agent_id} name={who.name} api={real ? PAY_ADMIN : SAMPLE_PAY_ADMIN} />,
  }
  return <>
    {news ? <WhatsNew key={news.since || ''} data={news} real={real} phone={phone} /> : <WhatsNewWait phone={phone} error={read.error} onRetry={read.reload} />}
    <DataProvider impl={team}><AdminTeam phone={phone} extra={extra} /></DataProvider>
  </>
}
