import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Files, Plus } from 'lucide-react'
import { useReactivation, useSampleActions, useSampleBilling, useSampleSettings } from '../data'
import { Chip, Drawer, useNote } from '../kit'
import { useProducts } from '../useProducts'
import { ReactivateDrawer, ReactivationCards } from '../Reactivate'
import { FreshLeadsCard } from '../FreshLeads1119'
import { SpendSliders } from '../PlanBuilder'
import { bandOf, dailyTotal, openSlotsPerWeek, planOf, spendOk } from '../spendPlan'
import { liveCampaigns } from '../leadsTabs1147'
import { usd } from '../motion'
import { Card, Btn } from './ui'
import { LISTS } from './where'

// P1293 — "Your lists": everybody Ohvara calls and texts for them. It's what Outreach was, without the second screen: one line per list, and a
// list opens with today's full card (its numbers, calls or texts or both, start, pause, remove). Fresh leads they buy are one more line.
const HOW = { both: 'Calls and texts', dialer: 'Calls', texts: 'Texts' }, WORD = { draft: ['mute', 'Not started'], paused: ['warn', 'Paused'], done: ['mute', 'Done'], waiting_scrub: ['mute', 'Checking'] }
const num = n => Number(n || 0).toLocaleString('en-US')
export default function Lists({ place }) {
  const rx = useReactivation(), { lists: all = [] } = rx.useLists(), lists = liveCampaigns(all), go = useNavigate(), { has } = useProducts(), { data: billing } = useSampleBilling(), money = usd()
  const [adding, setAdding] = useState(place.add), [spend, setSpend] = useState(false), one = place.list && lists.find(l => l.id === place.list), shut = () => go('/leads'), daily = dailyTotal(billing.spend)
  return (
    <Card title="Your lists" className="nw-lists" aside={<Btn icon={Plus} onClick={() => setAdding(true)} data-import-btn>Add leads</Btn>}>
      {lists.length === 0 && !has('leads') && <p className="nw-quiet">Add people you already have, from a file or one by one. We text them and you call them.</p>}
      <ul className="nw-rows">
        {lists.map(l => {
          const p = l.progress || {}, w = WORD[l.status], n = p.total || l.callable || 0
          return (
            <li key={l.id} className="nw-row is-list">
              <button type="button" className="nw-cover tp-bare" aria-label={`Open ${l.name}`} onClick={() => go(`/leads?list=${l.id}`)} data-list={l.id} />
              <span className="nw-row-t"><b>{l.name}</b><small>{[HOW[l.mode || 'texts'], `${num(n)} people`, p.hot > 0 && `${p.hot} hot`].filter(Boolean).join(' · ')}</small></span>
              {w && <span className="nw-row-e"><Chip tone={w[0]}>{w[1]}</Chip></span>}
            </li>
          )
        })}
        {has('leads') && (
          <li className="nw-row is-list">
            <button type="button" className="nw-cover tp-bare" aria-label="Change your daily lead spend" onClick={() => setSpend(true)} data-spend />
            <span className="nw-row-t"><b>Fresh leads</b><small>New people every day</small></span>
            <span className="nw-row-e"><b className="tp-money">{money(daily)}</b> a day</span>
          </li>
        )}
      </ul>
      {has('leads') && <FreshLeadsCard className="nw-in" />}
      {lists.length > 1 && <button type="button" className="nw-more" onClick={() => go(LISTS)} data-all-lists><Files size={14} aria-hidden="true" />See them all, or merge two</button>}

      <Drawer open={!!one} onClose={shut} title={one?.name || 'Your list'} sub="Everybody on it, and how we reach them"><div className="nw-onelist"><ReactivationCards hot={false} only={l => l.id === place.list} dialerLink={false} /></div></Drawer>
      <Drawer open={place.lists && !place.list} onClose={shut} title="Your lists" sub="Who we call and text for you" footer={<Btn icon={Plus} onClick={() => setAdding(true)}>Add leads</Btn>}><div className="nw-alllists"><ReactivationCards hot={false} dialerLink={false} empty={<p className="nw-quiet">No lists yet.</p>} /></div></Drawer>
      <ReactivateDrawer open={adding} onClose={() => { setAdding(false); if (place.add) shut() }} />
      {spend && <Spend onClose={() => setSpend(false)} />}
    </Card>
  )
}

function Spend({ onClose }) {
  const { data: billing } = useSampleBilling(), { data: settings } = useSampleSettings(), { setSpend } = useSampleActions(), note = useNote(), [spend, setDraft] = useState({ daily: dailyTotal(billing.spend) })
  return (
    <Drawer open onClose={onClose} title="Daily lead spend" sub="A change starts tomorrow at 12:00 AM your time"
      footer={<button type="button" className="tp-primary fx-accent" disabled={!spendOk(billing.plan, spend)} onClick={() => { setSpend(spend); note('Lead spend saved. It starts tomorrow'); onClose() }}>Save lead spend</button>}>
      <SpendSliders spend={spend} onSpend={setDraft} plan={billing.plan} mode="both" id="nw-spend" openSlots={openSlotsPerWeek(settings.week)} band={{ tier: planOf(billing), ...bandOf(planOf(billing)) }} />
    </Drawer>
  )
}
