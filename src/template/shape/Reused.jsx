import { useTeamTab } from '../useTeamPage'
import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import OldActivity from '../screens/Activity'
import OldBilling from '../screens/Billing'
import OldSettings from '../screens/Settings'
import OldSubmit from '../screens/Submit'
import { useSampleLeads } from '../data'
import { ActivityView } from '../Activity1231'
import { Drawer, Field, Switch, useNote } from '../kit'
import { useDeals } from '../useDeals1282'
import Orders from './Orders'
import { SERVICING } from './switches'
import { useNarrow } from './useNarrow'
import { Btn, Card, Page } from './ui'

// P1293 — pages that are fine as they are and only needed a calmer frame: quiet buttons, one title, nothing said twice. What each one gave
// up is in reused.css with where it went.

// Where "See all" in the bell goes: everything, a day at a time.
export function Activity() {
  const narrow = useNarrow(), team = useTeamTab().show, results = new URLSearchParams(useLocation().search).get('view') === 'results'
  return <Page title="Everything that happened" tabbed={false} back={{ to: '/', label: 'Overview' }} className="nw-act">{narrow && !results ? <ActivityView scope={team ? 'leader' : 'agent'} phone /> : <OldActivity />}</Page>
}

// Settings had its own Billing tab. There's one Billing page now, so its receipts moved there and old links go to it.
export function Settings() {
  const tab = new URLSearchParams(useLocation().search).get('tab')
  if (tab === 'billing') return <Navigate to="/billing" replace />
  return <Page title="Settings" tabbed={false} className="nw-set"><OldSettings /></Page>
}
export function Billing() { return <Page title="Billing" tabbed={false} className={`nw-bill${useTeamTab().member ? ' is-teamed' : ''}`}><OldBilling /><Orders /><Receipts /></Page> }
function Receipts() {
  const [v, setV] = useState({ email: 'dana.whitfield@example.com', on: true }), [edit, setEdit] = useState(null), note = useNote()
  return (
    <Card title="Receipts" sub={v.on ? `Emailed to ${v.email} the day you’re charged` : 'Not emailed. Every charge is in the list above'} className="nw-rcpt"
      aside={<><Btn onClick={() => setEdit(v.email)}>Change the email</Btn><Switch on={v.on} label="Email me each receipt" onChange={on => { setV(x => ({ ...x, on })); note(on ? 'Receipts are emailed to you' : 'No more receipt emails') }} /></>}>
      <Drawer open={edit != null} center onClose={() => setEdit(null)} title="Where should receipts go?" footer={<Btn blue disabled={!/^\S+@\S+\.\S+$/.test(edit || '')} onClick={() => { setV(x => ({ ...x, email: edit.trim() })); setEdit(null); note('Saved') }}>Save</Btn>}>
        <Field label="Email"><input type="email" className="tp-input" autoComplete="email" value={edit || ''} onChange={e => setEdit(e.target.value)} /></Field>
      </Drawer>
    </Card>
  )
}

// "Submit a policy" was three steps that hand it to our team. With Servicing off there's one way to say you sold something: Submit a deal.
// Old links (?lead=) open it with that person filled in.
export function Submit() { return SERVICING ? <Page title="Submit a policy" tabbed={false}><OldSubmit /></Page> : <ToDeal /> }
function ToDeal() {
  const { store } = useDeals(), { data: leads } = useSampleLeads(), { search } = useLocation(), go = useNavigate()
  useEffect(() => {
    const lead = leads.find(l => l.id === new URLSearchParams(search).get('lead'))
    store?.open(lead ? { lead } : {}); go('/clients', { replace: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
