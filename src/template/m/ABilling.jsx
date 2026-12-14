import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSampleBilling, useSampleActions, useDialerSide } from '../data'
import { useNote } from '../kit'
import { dailyTotal, planOf, bandOf, expected, deliveredRange, rangeWords, SLIDER, LEAD_FEE } from '../spendPlan'
import { usd } from '../motion'
import { isNativeApp } from '../../lib/native'
import { NATIVE_BILLING_TEXT, NativeBillingNote } from '../../components/native/NativeBillingNote'
import { useProducts } from '../useProducts'
import { PRICES, SETTINGS } from '../../lib/priceBook.js'
import { chargesOf } from '../billing917'
import { servicingParts, thisMonth, thisWeek, spendMonth, dayOf } from '../billing1148.js'
import { usageOf, textsOf, usd as dUsd, shortDay, PLAN_NAME, TEXTS_SOON, weekCents, includesLine } from '../../lib/dialer.js'
import { useMyBills } from '../useMyBills'
import { useFreshOpen } from '../useFreshOpen'
import { useServicingOpen } from '../useServicingOpen'
import { servicingAddRow, SERVICING_SOON } from '../../lib/servicing1011.js'
import { FRESH_SOON, FRESH_SOON_LINE } from '../../lib/freshLeads1161.js'
import { paths } from '../paths'
import { useTeamPays } from '../useAgency'
import { paysFor } from '../../lib/agency1131.js'
import Billing from '../screens/Billing'
import { GoLiveNote } from '../GoLive1135'
import { aheadLine } from '../../lib/liveDay'
import { CreditCard, Receipt, CalendarClock, PhoneIncoming, PhoneOutgoing, ShieldCheck, Upload, Users, Plus } from 'lucide-react'
import { useApp, SubPage, Row } from './AppKit'
import '../bill1148.css'

// P967 — Billing on the phone. P1148 (Brayden, Dec 11): no plans. This month (what's charged and when) on top, then one
// short list per product the agent has (Fresh leads with the spend slider, Uploaded leads, Servicing, Dialer, Team),
// an Add row for each product they don't have, the card and the recent charges. Everything else (change spend, pause,
// cancel, change card) is on "Products, card and charges", the portal's full Billing page. No payments inside the phone
// app (P775): there the slider is read-only, nothing is added, and Billing says it's managed on the website.
export default function ABilling({ root = false, nested }) {
  const app = useApp()
  const [params] = useSearchParams()
  const native = isNativeApp()
  if (typeof nested === 'string' ? nested === 'full' : !root && params.get('full') === '1') {
    return <SubPage title="Products, card and charges" className="is-wide">{native ? <NativeBillingNote /> : <div className="ma-embed"><Billing /></div>}</SubPage>
  }
  return <BillingSummary app={app} native={native} />
}

const Sym = ({ tone, icon: Icon }) => <span className={`ma-sym is-${tone}`}><Icon size={16} aria-hidden="true" /></span>

function BillingSummary({ app, native }) {
  const { data: b } = useSampleBilling()
  const { setSpend } = useSampleActions()
  const { has, picked } = useProducts()
  const pays = useTeamPays()
  const { data: dial } = useDialerSide().useDialer()
  const note = useNote()
  const money = usd()
  const cents = usd(true)
  const saved = dailyTotal(b.spend)
  const [daily, setDaily] = useState(saved)
  const tier = planOf(b)
  const { lo, hi } = bandOf(tier)
  const est = rangeWords(deliveredRange(expected({ daily }, b.take?.mode)))
  const leads = has('leads'), own = has('reactivation'), svc = has('servicing')
  const freshOpen = useFreshOpen()
  const svcOpen = useServicingOpen()
  const changed = daily !== saved
  const nothing = picked.length === 0
  const team = pays?.team || ''
  const teamPays = k => !!team && paysFor(pays, k)
  const rows = leads ? chargesOf(b) : chargesOf(b).filter(c => c.kind !== 'lead' && !c.tonight)
  const bills = useMyBills()   // P1157: real only; sample builds Weekly and Monthly below
  const svcP = servicingParts(b.clients?.total || 0)
  const dsub = dial && !dial.unavailable && dial.subscription && dial.subscription.status !== 'ended' ? dial.subscription : null
  const du = usageOf(dial?.usage)
  const spendM = spendMonth(saved, LEAD_FEE)
  const feeItem = bills?.monthly?.items?.find(x => x.key === 'team_fee')
  const nextBill = bills?.monthly?.next ? dayOf(bills.monthly.next) : b.nextBill
  const month = thisMonth({
    fresh: leads ? { monthly: tier.monthly, nextBill, paused: !!b.paused, spendMonth: spendM, paidByTeam: teamPays('leads_monthly') } : null,
    servicing: svc ? { monthly: svcP.total, nextBill, paidByTeam: teamPays('servicing') } : null,
    teamFee: feeItem ? { monthly: feeItem.cents / 100 } : null,
    nextBill,
    team,
  })
  const week = thisWeek(dsub, { minutes: dial?.usage?.minutes, texts: dial?.texts?.sent, texting: !!dial?.texting_live, team: teamPays('dialer') ? team : '' })
  const dt = textsOf(dial?.texts)
  const names = [leads && 'Fresh leads', own && 'Uploaded leads', svc && 'Servicing', dsub && PLAN_NAME].filter(Boolean).join(' + ') || 'Nothing on yet'
  const full = q => app.open(`${window.location.pathname}?full=1${q ? `&${q}` : ''}`)
  const save = () => { setSpend({ daily }); note('Lead spend saved. It starts with the next day not yet paid') }
  const foot = changed && !native ? <><button type="button" className="ma-btn is-soft is-grow is-tall ma-press" onClick={() => setDaily(saved)}>Undo</button><button type="button" className="ma-btn is-solid is-grow is-tall ma-press" onClick={save}>Save {money(daily)} a day</button></> : null
  const adds = [
    !own && { k: 'own', icon: Upload, tone: 'butter', title: 'Uploaded leads', sub: `Free to upload · runs on the ${PLAN_NAME}`, q: 'add=reactivation' },
    // P1161: Coming soon, nothing to tap, until admin opens Fresh leads.
    !leads && (freshOpen ? { k: 'leads', icon: PhoneIncoming, tone: 'sky', title: 'Fresh leads', sub: `${money(tier.monthly)} a month + your daily lead spend (+10%)`, q: 'add=leads' }
      : { k: 'leads', icon: PhoneIncoming, tone: 'sky', title: 'Fresh leads', sub: FRESH_SOON_LINE, soon: true }),
    // P1011: Coming soon, nothing to tap, until admin opens Servicing.
    !svc && servicingAddRow(svcOpen, { k: 'servicing', icon: ShieldCheck, tone: 'sage', title: 'Servicing', sub: `${money(svcP.base)} a month up to ${PRICES.servicingBase} clients`, q: 'add=servicing' }),
    !dsub && dial && !dial.unavailable && { k: 'dialer', icon: PhoneOutgoing, tone: 'apricot', title: PLAN_NAME, sub: `${dUsd(weekCents(dial.price || {}))} a week · ${includesLine(dial.price || {})}`, to: paths.dialer() },
  ].filter(Boolean)
  return (
    <SubPage big title="Billing" line={names} foot={foot}>
      <div className={`ma-paybar ma-rise${b.payment?.failed ? ' is-bad' : ''}`}>
        <span className={`ma-sym ${b.payment?.failed ? 'is-coral' : 'is-sage'}`}><CreditCard size={16} aria-hidden="true" /></span>
        <span className="ma-grow"><b>{b.payment?.failed ? 'Card declined' : nothing ? 'Nothing on yet' : 'Paid up'}</b><small>{b.payment?.failed ? 'Fix it to keep leads coming' : leads ? 'Next charge tonight' : svc && nextBill ? `Next bill ${nextBill}` : week ? `Next weekly charge ${week.day}` : 'You only pay for what you start'}</small></span>
        {b.payment?.failed && !native && <button type="button" className="ma-pillbtn is-tone is-coral is-sm ma-press" onClick={() => full()}>Fix</button>}
      </div>

      {/* P1157: Weekly (the Dialer + Text campaign) and Monthly (one bill, one date) */}
      <p className="ma-cap is-out">Weekly</p>
      <div className="ma-glass ma-list" data-block="week">
        {week ? <>
          <div className="ma-row"><Sym tone="apricot" icon={PhoneOutgoing} /><span className="ma-grow"><b>{PLAN_NAME}</b><small>{week.team ? `Paid by ${week.team}` : week.status === 'canceling' ? `Ends ${shortDay(dsub.cancel_at)}` : `Next charge ${week.day}, ${shortDay(dsub.period_end)}`}</small></span><span className="ma-val tp-money">{week.team ? '$0' : cents(week.next)}</span></div>
          <div className="ma-row"><span className="ma-grow"><b>{du.line}</b><small>{week.texting ? dt.line : TEXTS_SOON}{week.extra > 0 ? ` · ${cents(week.extra)} extra, added to the next weekly charge` : ''}</small></span></div>
        </> : <div className="ma-row"><span className="ma-grow"><b>Nothing weekly yet</b><small>{PLAN_NAME}: {dUsd(weekCents(dial?.price || {}))} a week</small></span></div>}
      </div>

      <p className="ma-cap is-out">Monthly</p>
      <div className="ma-glass ma-list" data-block="month">
        <div className="ma-row"><span className="ma-grow"><b className="tp-money ma-b48-total">{money(Math.round(bills?.monthly ? bills.monthly.total_cents / 100 : month.bill))}</b><small>{nextBill && month.bill > 0 ? `One bill, next on ${nextBill}` : 'Nothing monthly yet'}</small></span></div>
        {month.lines.map(l => (
          <div key={l.key} className="ma-row" data-line={l.key}><span className="ma-grow"><b>{l.label}</b><small>{l.team ? `Paid by ${l.team}` : l.when}</small></span><span className="ma-val tp-money">{l.team ? '$0' : `${l.estimate ? '~' : ''}${money(Math.round(l.amount || 0))}`}</span></div>
        ))}
      </div>

      {leads && <>
        <p className="ma-cap is-out">Fresh leads</p>
        <GoLiveNote className="is-phone ma-rise" />
        <div className="ma-spend ma-rise">
          <div className="ma-spend-top"><span>Daily lead spend</span><small>charged each night</small></div>
          <b className="ma-spend-big"><span className="tp-money">{money(daily)}</span><em> a day</em></b>
          <input className="ma-range" type="range" min={Math.min(lo, saved)} max={Math.max(hi, saved)} step={SLIDER.step} value={daily} disabled={native}
            onChange={e => setDaily(Number(e.target.value))} aria-label="Daily lead spend" style={{ '--p': `${((daily - Math.min(lo, saved)) / Math.max(1, Math.max(hi, saved) - Math.min(lo, saved))) * 100}%` }} />
          <span className="ma-spend-est">About {est} appointments or live calls a week</span>
          <small className="ma-spend-fine">{aheadLine(SETTINGS.daysAhead)} Plus the 10% booking desk.</small>
          {native && <small className="ma-spend-fine">{NATIVE_BILLING_TEXT}</small>}
        </div>
        <div className="ma-glass ma-list" data-block="leads">
          <div className="ma-row"><Sym tone="sky" icon={PhoneIncoming} /><span className="ma-grow"><b>Monthly fee</b><small>{teamPays('leads_monthly') ? `Paid by ${team}` : b.nextBill ? `Next on ${b.nextBill}` : 'Each month'}</small></span><span className="ma-val tp-money">{teamPays('leads_monthly') ? '$0' : `${money(tier.monthly)}/mo`}</span></div>
          <div className="ma-row"><Sym tone="stone" icon={CalendarClock} /><span className="ma-grow"><b>{b.paused ? 'Paused' : 'Next charge'}</b><small>{b.paused ? 'No lead spend while paused' : `Tonight · lead spend for ${b.nightNow?.forDay || 'the next day'}`}</small></span><span className="ma-val tp-money">{b.paused ? '–' : cents(b.nightNow?.tonight?.total || 0)}</span></div>
        </div>
      </>}

      {own && <>
        <p className="ma-cap is-out">Uploaded leads</p>
        <div className="ma-glass ma-list" data-block="own">
          <div className="ma-row"><Sym tone="butter" icon={Upload} /><span className="ma-grow"><b>No charge per appointment</b><small>{`Included in the ${PLAN_NAME}`}</small></span></div>
        </div>
      </>}

      {svc && <>
        <p className="ma-cap is-out">Servicing</p>
        <div className="ma-glass ma-list" data-block="servicing">
          <div className="ma-row"><Sym tone="sage" icon={ShieldCheck} /><span className="ma-grow"><b>Monthly</b><small>{teamPays('servicing') ? `Paid by ${team}` : svcP.blocks ? `${money(svcP.base)} + ${svcP.blocks} × ${money(svcP.blockPrice)} per extra ${svcP.step}` : `Up to ${PRICES.servicingBase} clients`}</small></span><span className="ma-val tp-money">{teamPays('servicing') ? '$0' : `${money(svcP.total)}/mo`}</span></div>
          <div className="ma-row"><span className="ma-grow"><b>{svcP.clients} clients</b><small>{svcP.room ? `Room for ${svcP.room} at this price` : 'All your clients'}</small></span></div>
        </div>
      </>}

      {team && <>
        <p className="ma-cap is-out">Team</p>
        <div className="ma-glass ma-list" data-block="team">
          <div className="ma-row"><Sym tone="sky" icon={Users} /><span className="ma-grow"><b>{team}</b><small>{(pays.items || []).length ? 'Pays for some of your products' : 'Agency prices on everything'}</small></span></div>
        </div>
      </>}

      <p className="ma-cap is-out">Card</p>
      <div className="ma-glass ma-list">
        <div className="ma-row"><Sym tone="sky" icon={CreditCard} /><span className="ma-grow"><b>{b.card?.onFile === false ? 'No card' : `${b.card?.brand || 'Card'} ${b.card?.last4 || ''}`.trim()}</b><small>{b.payment?.failed ? 'Declined. Fix it to keep leads coming' : 'Shows as OHVARA LEADS'}</small></span>{!native && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => full()}>Update</button>}</div>
      </div>

      {adds.length > 0 && !native && <>
        <p className="ma-cap is-out">{nothing ? 'Start something' : 'Add a product'}</p>
        <div className="ma-glass ma-list" data-block="add">
          {adds.map(a => (a.soon
            ? <Row key={a.k} className="is-soon" chev={false} lead={<Sym tone={a.tone} icon={a.icon} />} title={a.title} sub={a.sub} right={<span className="ma-tag" data-soon={a.k}>{a.k === 'servicing' ? SERVICING_SOON : FRESH_SOON}</span>} />
            : <Row key={a.k} onClick={() => (a.to ? app.open(a.to) : full(a.q))} lead={<Sym tone={a.tone} icon={a.icon} />} title={a.title} sub={a.sub} right={<Plus size={16} aria-hidden="true" />} />))}
        </div>
      </>}

      {rows.filter(c => !c.tonight).length > 0 && <>
        <p className="ma-cap is-out">Recent charges</p>
        <div className="ma-glass ma-list">
          {rows.filter(c => !c.tonight).slice(0, 5).map(c => (
            <div key={c.id} className="ma-row"><Sym tone="stone" icon={Receipt} /><span className="ma-grow"><b>{c.label}</b><small>{String(c.at || '').replace(/, \d{1,2}(:\d\d)? (AM|PM)$/, '')}{c.status === 'declined' ? ' · declined' : ''}</small></span><span className={`ma-val tp-money${c.status === 'declined' ? ' is-bad' : ''}`}>{cents(c.amount)}</span></div>
          ))}
        </div>
      </>}

      <p className="ma-cap is-out">Change something</p>
      <div className="ma-glass ma-list">
        <Row onClick={() => full()} title="Products, card and charges" sub={native ? NATIVE_BILLING_TEXT : 'Change spend, pause, add or remove products, update card'} />
        {/* P1131: start your own team (Agency) or see what your team pays for you, on the full Billing page. */}
        {!native && <Row onClick={() => full()} title="Your team" sub="Build your own team, or see what your team pays for" />}
      </div>
    </SubPage>
  )
}
