import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSampleBilling, useSampleActions, useDialerSide, useDataSource } from '../data'
import { useNote } from '../kit'
import { dailyTotal, planOf, bandOf, expected, deliveredRange, rangeWords, SLIDER, LEAD_FEE } from '../spendPlan'
import { usd } from '../motion'
import { isNativeApp } from '../../lib/native'
import { NATIVE_BILLING_TEXT, NativeBillingNote } from '../../components/native/NativeBillingNote'
import { useProducts } from '../useProducts'
import { PRICES, SETTINGS } from '../../lib/priceBook.js'
import { chargesOf, cardWords } from '../billing917'
import { Pair } from '../Pair1181'
import { servicingParts, thisMonth, thisWeek, spendMonth, dayOf } from '../billing1148.js'
import { usageOf, textsOf, usd as dUsd, shortDay, PLAN_NAME, TEXTS_SOON, weekCents, includesLine } from '../../lib/dialer.js'
import { useMyBills } from '../useMyBills'
import { useFreshOpen } from '../useFreshOpen'
import { useServicingOpen } from '../useServicingOpen'
import { SERVICING_SOON, SERVICING_SOON_LINE } from '../../lib/servicing1011.js'
import { FRESH_SOON, FRESH_SOON_LINE } from '../../lib/freshLeads1161.js'
import { paths } from '../paths'
import { useTeamPays, useAgency } from '../useAgency'
import { useMyTeam } from '../useMyTeam'
import { useTeamTab } from '../useTeamPage'
import { useTeamJoin } from '../teamJoin1180'
import '../p1180.css'
import { paysFor } from '../../lib/agency1131.js'
import Billing from '../screens/Billing'
import { GoLiveNote } from '../GoLive1135'
import { aheadLine } from '../../lib/liveDay'
import { CreditCard, Receipt, PhoneIncoming, PhoneOutgoing, ShieldCheck, Users, UserPlus, Upload } from 'lucide-react'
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
// P1180: one product's banner on the phone. facts: [[label, value]].
function PBan({ k, tone, icon, title, on, chip, line, facts, actions, children }) {
  return (
    <section className={`ma-ban ma-rise ${on ? `is-on is-${tone}` : 'is-off'}`} data-product={k} data-on={on ? 'yes' : 'no'} aria-label={title}>
      <div className="ma-ban-h"><Sym tone={on ? tone : 'stone'} icon={icon} /><span className="ma-grow"><b>{title}</b>{line && <small>{line}</small>}</span>{chip || null}</div>
      {facts && <dl className="ma-ban-facts">{facts.filter(Boolean).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>}
      {children}
      {actions ? <div className="ma-ban-acts">{actions}</div> : null}
    </section>
  )
}

function BillingSummary({ app, native }) {
  const { data: b } = useSampleBilling()
  const cw = cardWords(b.card) // P1181
  const { setSpend } = useSampleActions()
  const { has, picked } = useProducts()
  const pays = useTeamPays()
  const real = useDataSource() === 'real'
  const { data: myTeam } = useMyTeam()
  const { data: agency } = useAgency()
  const teamTab = useTeamTab()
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
  // P1180: the banners (same order and rules as the desktop's Products).
  const dialHas = !!dsub || own
  const teamOn = teamTab.show || !!team || !!(real && myTeam?.team)
  const teamName = team || myTeam?.team?.name || (agency?.team && !agency.member ? agency.team.name : '') || ''
  const join = useTeamJoin({ canPay: false })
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

      {/* P1180 (Brayden, Dec 14): one Products list, the same banners as the desktop, stacked. In colour: what you have
          (key facts, main button). Grayed out: what you can add (one action). Phone app: nothing is paid for here (P775). */}
      <p className="ma-cap is-out">Products</p>
      <div className="ma-b80">
        <PBan k="dialer" tone="apricot" icon={PhoneOutgoing} title={PLAN_NAME} on={dialHas}
          chip={dialHas && <span className="ma-tag">{week?.team ? `Paid by ${week.team}` : week?.status === 'canceling' ? `Ends ${shortDay(dsub.cancel_at)}` : dsub ? 'On' : 'Dialer off'}</span>}
          line={dsub ? `Every ${week.day} · uploading leads included` : own ? `Uploading is free. Start the ${PLAN_NAME} to run campaigns` : `${dUsd(weekCents(dial?.price || {}))} a week · ${includesLine(dial?.price || {})}`}
          facts={dsub ? [
            ['Price', week.team ? 'Team pays' : `${cents(week.price)} / week`],
            [week.status === 'canceling' ? 'Ends' : 'Next charge', week.status === 'canceling' ? shortDay(dsub.cancel_at) : `${week.day}, ${shortDay(dsub.period_end)}`],
            ['This week', du.line],
          ] : null}
          actions={dsub
            ? <Pair block><button type="button" className="ma-pillbtn is-sm is-tone is-apricot ma-press" onClick={() => app.openSub('import')} data-import="own"><Upload size={16} aria-hidden="true" />Import leads</button><button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => app.open(paths.dialer())}><PhoneOutgoing size={16} aria-hidden="true" />Open the Dialer</button></Pair>
            : !native && dial && !dial.unavailable && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => app.open(paths.dialer())} data-add="dialer">Start</button>} />

        {leads ? (
          <PBan k="leads" tone="sky" icon={PhoneIncoming} title="Fresh leads" on
            chip={<span className="ma-tag">{teamPays('leads_monthly') ? `Paid by ${team}` : b.paused ? 'Paused' : 'On'}</span>}
            line={`${money(tier.monthly)} a month + your daily lead spend (+10%)`}
            facts={[
              ['Monthly fee', teamPays('leads_monthly') ? 'Team pays' : `${money(tier.monthly)}/mo`],
              [b.paused ? 'Paused' : 'Next charge', b.paused ? 'No lead spend' : `Tonight · ${cents(b.nightNow?.tonight?.total || 0)}`],
            ]}>
            <GoLiveNote className="is-phone" />
            <div className="ma-spend">
              <div className="ma-spend-top"><span>Daily lead spend</span><small>charged each night</small></div>
              <b className="ma-spend-big"><span className="tp-money">{money(daily)}</span><em> a day</em></b>
              <input className="ma-range" type="range" min={Math.min(lo, saved)} max={Math.max(hi, saved)} step={SLIDER.step} value={daily} disabled={native}
                onChange={e => setDaily(Number(e.target.value))} aria-label="Daily lead spend" style={{ '--p': `${((daily - Math.min(lo, saved)) / Math.max(1, Math.max(hi, saved) - Math.min(lo, saved))) * 100}%` }} />
              <span className="ma-spend-est">About {est} appointments or live calls a week</span>
              <small className="ma-spend-fine">{aheadLine(SETTINGS.daysAhead)} Plus the 10% booking desk.</small>
              {native && <small className="ma-spend-fine">{NATIVE_BILLING_TEXT}</small>}
            </div>
          </PBan>
        ) : (
          // P1161: Coming soon, nothing to tap, until admin opens Fresh leads.
          <PBan k="leads" tone="sky" icon={PhoneIncoming} title="Fresh leads" on={false}
            line={freshOpen ? `${money(tier.monthly)} a month + your daily lead spend (+10%)` : FRESH_SOON_LINE}
            chip={!freshOpen && <span className="ma-tag" data-soon="leads">{FRESH_SOON}</span>}
            actions={freshOpen && !native && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => full('add=leads')} data-add="leads">Start</button>} />
        )}

        {svc ? (
          <PBan k="servicing" tone="sage" icon={ShieldCheck} title="Servicing" on
            chip={<span className="ma-tag">{teamPays('servicing') ? `Paid by ${team}` : 'On'}</span>}
            line={svcP.blocks ? `${money(svcP.base)} + ${svcP.blocks} × ${money(svcP.blockPrice)} per extra ${svcP.step}` : `Up to ${PRICES.servicingBase} clients`}
            facts={[
              ['Monthly', teamPays('servicing') ? 'Team pays' : `${money(svcP.total)}/mo`],
              ['Clients', svcP.room ? `${svcP.clients} of ${svcP.room}` : `${svcP.clients}`],
            ]}
            actions={<button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => app.goTab('clients')}><Users size={16} aria-hidden="true" />Your clients</button>} />
        ) : (
          // P1011: Coming soon, nothing to tap, until admin opens Servicing.
          <PBan k="servicing" tone="sage" icon={ShieldCheck} title="Servicing" on={false}
            line={svcOpen ? `${money(svcP.base)} a month up to ${PRICES.servicingBase} clients` : SERVICING_SOON_LINE}
            chip={!svcOpen && <span className="ma-tag" data-soon="servicing">{SERVICING_SOON}</span>}
            actions={svcOpen && !native && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => full('add=servicing')} data-add="servicing">Start</button>} />
        )}

        {teamOn ? (
          <PBan k="team" tone="butter" icon={Users} title="Team" on chip={<span className="ma-tag">On</span>}
            line={teamTab.show ? `You ${teamTab.kind === 'house' ? 'lead' : 'run'} ${teamName || 'your team'}` : team ? `${team} pays for some of your products` : `You’re on ${teamName}`}
            facts={[['Your team', teamName || '–'], ['You', teamTab.show ? (teamTab.kind === 'house' ? 'Team Leader' : 'Agency Owner') : 'On the team'], !(teamTab.show && teamTab.kind !== 'house') && ['Team fee', 'No team fee']]}
            actions={teamTab.show && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => app.openSub('team')}><Users size={16} aria-hidden="true" />Manage</button>} />
        ) : (
          <PBan k="team" tone="butter" icon={Users} title="Team" on={false} line={join.line} chip={join.request && <span className="ma-tag">Request sent</span>}
            actions={<Pair block>
              {join.request
                ? <button type="button" className="ma-pillbtn is-sm ma-press" disabled={join.busy} onClick={join.cancel} data-team-act="cancel">Cancel request</button>
                : <button type="button" className="ma-pillbtn is-sm is-tone is-butter ma-press" disabled={join.busy} onClick={join.ask} data-team-act="join"><UserPlus size={16} aria-hidden="true" />Request to join our team</button>}
              {!native && join.canStart && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => full()} data-team-act="start">{join.startWord}</button>}
            </Pair>}>
            {join.savings}
          </PBan>
        )}
      </div>

      <p className="ma-cap is-out">Card</p>
      <div className="ma-glass ma-list">
        <div className="ma-row"><Sym tone="sky" icon={CreditCard} /><span className="ma-grow"><b>{cw.label}</b><small>{b.payment?.failed ? 'Declined. Fix it to keep leads coming' : cw.known ? 'Shows as OHVARA LEADS' : 'Added when you first pay for something'}</small></span>{!native && <button type="button" className="ma-pillbtn is-sm ma-press" onClick={() => full()}>{cw.known ? 'Change' : 'Add card'}</button>}</div>
      </div>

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
      </div>
    </SubPage>
  )
}
