import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { paths } from '../paths'
import { CreditCard, Check, PauseCircle, PlayCircle, LogOut, CalendarClock, Clock, CircleAlert, Wallet, CalendarCheck2, Users, BadgeCheck, Target, SlidersHorizontal, Clock3, MapPin, ShieldCheck, MessageSquare, PhoneIncoming, PhoneOutgoing, Layers, Plus, Upload } from 'lucide-react'
import { useSampleBilling, useSampleActions, useSampleAppointments, useDataSource, useDialerSide } from '../data'
import { Chip, Drawer, Field, SampleTag, Seg, useNote } from '../kit'
import { Select } from '../Select'
import { usd } from '../motion'
import { DeskInfo } from '../../components/agent/DeskInfo'
import { deskBreakdown, monthlyEstimate, deskLines } from '../../lib/bookingDesk'
import { bought, planOf, dailyTotal, spendOk, nightlyFor, feeWords, LEAD_FEE, PAID_MIN_DAILY, bandOf } from '../spendPlan'
import { liveHoursText } from '../../lib/leadSplit'
import { cardOf, chargesOf } from '../billing917'
import '../p878.css'
import '../p893.css'
import '../bill910.css'
import '../bill1148.css'
import { StatesDrawer } from '../YourStates'
import { useAgentStates, statesText } from '../useStates'
import { dayWords as stateDayWords } from '../adStates'
import { ProductDrawers, CardFormInline } from '../Products955'
import { useStartList } from '../useStartList'
import { stateOf, canRemove, dayWords } from '../productsView'
import { useProductPanel } from '../useProductPanel'
import { useProducts } from '../useProducts'
import { PRICES, SETTINGS, firstDays } from '../../lib/priceBook.js'
import { aheadLine } from '../../lib/liveDay.js'
import { GoLiveNote } from '../GoLive1135'
import { TeamCard } from '../Team1120'
import { StartTeamCard, TeamPaysCard, TeamMoneyLines } from '../Agency1131'
import { useTeamTab } from '../useTeamPage'
import '../team1159.css'
import { useTeamPays } from '../useAgency'
import { useMyTeam } from '../useMyTeam'
import { paysFor } from '../../lib/agency1131.js'
import { usageOf, textsOf, usd as dUsd, shortDay, PLAN_NAME, TEXTS_SOON, weekCents, includesLine } from '../../lib/dialer.js'
import { servicingParts, thisMonth, thisWeek, spendMonth, dayOf } from '../billing1148.js'
import { useMyBills } from '../useMyBills'

// P1148 (Brayden, Dec 11): Billing for pay-for-what-you-need. No plans: the page is built around the products the agent
// actually has, each its own section (Uploaded leads, Fresh leads, Servicing, Dialer, Team), with one Add row per
// product they don't have. On top, "This month": what they'll be charged and when, and the card on file. Then the
// charges, newest first. Display only: what is charged and when is still the server's (no billing logic changed here).
// History kept from P878–P1135: one daily spend on a slider (Change daily spend), 10% booking desk, paid 4 days ahead
// (the go-live day, never a time), pause, cancel, results, states and hours. ?billing=failed previews a declined
// night, ?card=none no card, ?products=reactivation|leads|leads,servicing|none a mix, ?agency=member a team-paid agent,
// ?dialer=none no Dialer.

// P1120: a team agent's own book (billing_book_for, team: true) wins over the public list prices on screen.
const teamBook = b => (b?.prices?.team ? b.prices : null)
const setupOf = b => teamBook(b)?.setupFee ?? PRICES.setupFee
const money = usd()
const pct = v => (v == null ? '–' : `${Math.round(v * 100)}%`)
const cost = v => (v == null ? '–' : money(Math.round(v)))
const money2 = v => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(v)) ? 0 : 2, maximumFractionDigits: 2 })}`

// P1017: the dates in the pause and cancel drawers. Sample keeps the sample week; a real agent sees today and the
// end of this week (Sunday) from their own clock, never the sample Nov 3 / Nov 8.
const dayLabel = d => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
function billDates(real, now = new Date()) {
  if (!real) return { today: 'Tue, Nov 3', weekEnd: 'Sun, Nov 8' }
  const end = new Date(now)
  end.setDate(now.getDate() + ((7 - now.getDay()) % 7))
  return { today: dayLabel(now), weekEnd: dayLabel(end) }
}
const useBillDates = () => billDates(useDataSource() === 'real')

// P890: the next four Mondays after tomorrow, as { label: 'Mon, Nov 16', iso: '2026-11-16' } (lead_pause_set takes the iso).
function pauseDays(from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 2)
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1)
  return Array.from({ length: 4 }, (_, k) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 * k)
    const iso = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
    return { label: x.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }), iso }
  })
}
// Pause (N-A-30, N-I-03): dates or until resumed; what stops and what keeps going; the billing effect; a reminder 2
// days before it ends; it resumes by itself.
function PauseDrawer({ open, onClose, appts }) {
  const bd = useBillDates()
  const { pause } = useSampleActions()
  const note = useNote()
  const [mode, setMode] = useState('dates')
  const [days] = useState(() => pauseDays())
  const [until, setUntil] = useState(days[1].label)
  const inPause = appts.filter(a => a.kind === 'lead' && a.date >= 3)
  const save = () => {
    const untilIso = mode === 'dates' ? days.find(x => x.label === until)?.iso || null : null
    pause({ from: bd.today, until: mode === 'dates' ? until : null, untilIso })
    note(mode === 'dates' ? `Paused until ${until}. Lead spend and new leads stop` : 'Paused until you resume. Lead spend and new leads stop')
    onClose()
  }
  return (
    <Drawer open={open} onClose={onClose} title="Pause Fresh leads" sub="Your lead spend stops, and no new leads come in"
      footer={<><button type="button" className="tp-primary fx-accent" onClick={save}><PauseCircle size={15} />Pause</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Keep going</button></>}>
      <div className="lc-q"><b>For how long?</b><Seg role="radiogroup" label="For how long?" value={mode} onChange={setMode} options={[{ key: 'dates', label: 'Until a date' }, { key: 'open', label: 'Until I resume' }]} /></div>
      {mode === 'dates' && <Field label="Resume on" hint="Lead spend starts again by itself that morning. We remind you 2 days before."><Select label="Resume on" value={until} onChange={setUntil} options={days.map(x => x.label)} /></Field>}
      <div className="sp-effects">
        <div><h3>Stops</h3><ul><li>Your lead spend: none is used while you{'’'}re paused</li><li>New leads</li><li>Live calls ringing you</li></ul></div>
        <div><h3>Keeps going</h3><ul><li>Appointments already booked ({inPause.length}). Keep them, or move them from Calendar</li><li>Leads the team is already reaching</li><li>Servicing for every client</li><li>The Fresh leads monthly fee: it keeps charging as usual</li></ul></div>
      </div>
      {inPause.length > 0 && <ul className="fx-rows">{inPause.map(a => <li key={a.id} className="fx-row is-flat"><span className="fx-row-ic"><CalendarClock size={15} aria-hidden="true" /></span><span className="tp-grow"><b>{a.who}</b><small>{a.day}, Nov {a.date}, {a.time}</small></span><Chip tone="blue">Still on</Chip></li>)}</ul>}
      <p className="tp-sub">No lead spend is charged while you{'’'}re paused. The monthly fee keeps charging, so servicing never stops. Any credit waits and comes off your first charge when you{'’'}re back.</p>
    </Drawer>
  )
}

// Cancel (N-I-05): why, an option that fits the reason, when it takes effect, the final bill, what happens, confirm.
// P1118: on real data a cancel ends every monthly product on the next bill date (billing_cancel_plan). P1148: it names
// the products it ends instead of "your plan".
const REASONS = ['It costs too much', 'Not enough appointments', 'Not closing enough', 'Taking a break', 'Leaving insurance', 'Something else']
function CancelDrawer({ open, onClose, b, what, onPause, onTalk }) { // P1107: onTalk opens Messages (Ohvara support), no call request
  const bd = useBillDates()
  const { cancelPlan, setSpend, setProducts } = useSampleActions()
  const note = useNote()
  const real = useDataSource() === 'real'
  const ends = real ? (b.nextBill || 'your next bill date') : bd.weekEnd
  const [why, setWhy] = useState('')
  const [sure, setSure] = useState(false)
  const offer = {
    'It costs too much': b.products !== 'servicing' ? [`Lower your daily spend to ${money(PAID_MIN_DAILY)}`, () => { setSpend({ daily: PAID_MIN_DAILY }); note(`Lead spend lowered to ${money(PAID_MIN_DAILY)} a day. Starts tomorrow`); onClose() }] : ['Message Ohvara support first', () => { onClose(); onTalk() }],
    'Not enough appointments': ['Message Ohvara support first', () => { onClose(); onTalk() }],
    'Not closing enough': ['Message Ohvara support first', () => { onClose(); onTalk() }],
    'Taking a break': b.products !== 'servicing' ? ['Pause instead', () => { onClose(); onPause() }] : null,
    'Leaving insurance': null,
    'Something else': ['Message Ohvara support first', () => { onClose(); onTalk() }],
  }[why]
  const svcOnly = why === 'It costs too much' && b.products === 'both'
  const done = () => { cancelPlan({ why, on: ends }); note(real ? `Cancelled. ${what} end on ${ends}. Everything keeps running until then` : 'Cancelled. A confirmation email is on its way'); onClose() }
  return (
    <Drawer open={open} onClose={onClose} title={`Cancel ${what}`} sub="We’re sorry to see you go"
      footer={<><button type="button" className="tp-btn ov-ghost tp-danger" disabled={!why || !sure} onClick={done}>Cancel {what}</button><button type="button" className="tp-primary fx-accent" onClick={onClose}>Keep everything</button></>}>
      <Field label="Why are you leaving?"><Select label="Why are you leaving?" placeholder="Pick a reason" value={why} onChange={v => { setWhy(v); setSure(false) }} options={REASONS} /></Field>
      {offer && <button type="button" className="lc-nudge" onClick={offer[1]}><span className="tp-grow"><b>{offer[0]}</b><small>Most agents who pick this stay.</small></span><span className="lc-nudge-go">Try it</span></button>}
      {svcOnly && <button type="button" className="lc-nudge" onClick={() => { setProducts('servicing'); note(`Switched to Servicing only. Fresh leads stop on ${ends}`); onClose() }}><span className="tp-grow"><b>Keep Servicing only</b><small>Your clients stay looked after. No new leads.</small></span><span className="lc-nudge-go">Switch</span></button>}
      {why && <>
        <div className="sp-effects">
          <div><h3>When</h3><ul><li>Ends {ends}{real ? ', your next bill date' : ', the end of this week'}</li><li>New leads stop then; booked appointments stay on your calendar</li></ul></div>
          <div><h3>After that</h3><ul><li>The team stops servicing your clients</li><li>Your portal stays open for 30 days to download your book</li></ul></div>
        </div>
        <div className="pb-row"><span>Final bill</span><b className="tp-money">This month, as usual</b></div>
        {b.nightNow && <div className="pb-row"><span>Unspent lead spend credit, refunded</span><b className="tp-money">{money(b.nightNow.credit * (1 + b.nightNow.tonight.rate))}</b></div>}
        {setupOf(b) > 0 && <p className="tp-sub">The {money(setupOf(b))} setup fee isn{'’'}t refunded.</p>}
        <label className="tp-check"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /><span>I understand {what} stop on {ends}.</span></label>
        <p className="tp-sub">We email you a confirmation. You can come back any time.</p>
      </>}
    </Drawer>
  )
}

// P910 — the results metrics in a clean grid of colour-coded tiles, for the week or the month.
function ResultTiles({ rows }) {
  const r = bought(rows)
  const tiles = [
    ['spent', 'Spent', money(r.spent), 'blue', Wallet, `${r.leads} leads`],
    ['booked', 'Booked', r.booked + r.transferred, 'teal', CalendarCheck2, `${r.booked} on your calendar · ${r.transferred} live`],
    ['shows', 'Shows', r.showed, 'violet', Users, r.showRate == null ? 'No show rate yet' : `${pct(r.showRate)} show rate`],
    ['sold', 'Sold', r.sold, 'green', BadgeCheck, r.closeRate == null ? 'None yet' : `${pct(r.closeRate)} of calls you took`],
    ['per_sale', 'Cost per sale', cost(r.perSale), 'warn', Target, r.perSale == null ? 'After your first sale' : 'Spend ÷ sales'],
  ]
  return (
    <ul className="bl-tiles" aria-label="Your results">
      {tiles.map(([k, label, v, tone, Icon, sub], i) => (
        <li key={k} className={`bl-tile is-${tone}`} style={{ '--i': i }} data-metric={k}>
          <span className="bl-tile-k"><Icon size={15} aria-hidden="true" />{label}</span>
          <b className={k === 'spent' || k === 'per_sale' ? 'tp-money' : 'tp-num'}>{v}</b>
          <small>{sub}</small>
        </li>
      ))}
    </ul>
  )
}

// P914/P1148 — Change daily spend: one slider, $50 to $500 a day. As it moves, the nightly charge (spend + the booking
// desk, 10%) and about a month update live. The monthly fee never moves with it. Nothing changes until Save; it
// applies from the next charge.
function SpendEditor({ tier, daily, onDaily, dirty, ok, onSave, onReset, forDay }) {
  const { lo, hi } = bandOf(tier)
  const v = Math.max(lo, Math.min(hi, daily))
  const night = nightlyFor('paid', v)
  const est = monthlyEstimate(v, LEAD_FEE)
  return (
    <div className="bl-spend">
      <div className="bl-spend-h">
        <label htmlFor="bl-daily">Daily lead spend</label>
        <b className="tp-money" aria-live="polite">{money(v)}<small> / day</small></b>
      </div>
      <input id="bl-daily" className="pb-range bl-range" type="range" min={lo} max={hi} step={5} value={v}
        style={{ '--w': hi > lo ? (v - lo) / (hi - lo) : 0 }} aria-valuetext={`${money(v)} a day`} onChange={e => onDaily(Number(e.target.value))} />
      <div className="bl-spend-scale" aria-hidden="true"><small>{money(lo)}</small><small>{money(hi)}</small></div>
      <dl className="bl-spend-live">
        <div className="bl-night"><dt>Charged each night</dt><dd><b className="tp-money">{money(night.total)} a night</b>{deskLines(night.net, night.fee).map(t => <small key={t}>{t}</small>)}</dd></div>
        <div><dt>Fresh leads</dt><dd><b className="tp-money">{money(tier.monthly)}</b><small>a month, any spend</small></dd></div>
        <div><dt>About a month</dt><dd><b className="tp-money">{money(spendMonth(v, LEAD_FEE))}</b><small>Lead spend + {feeWords}</small></dd></div>
      </dl>
      <p className="sc-est bl-est" data-testid="bl-estimate">{est.text} <DeskInfo rate={LEAD_FEE} label="" /></p>
      {dirty && (
        <div className="bl-spend-save">
          <small className="tp-grow">Applies from the next charge, for {forDay}. Days already paid keep their spend.</small>
          <button type="button" className="tp-btn ov-ghost" onClick={onReset}>Reset</button>
          <button type="button" className="tp-primary fx-accent" disabled={!ok} onClick={onSave}>Save</button>
        </div>
      )}
    </div>
  )
}

// P910 — paid days in hand (P1135: 4 ahead): today and the next days are paid; each evening one more day is charged. A
// day that isn't paid when it starts brings no new leads (the ads never run on it). Days only, never a time.
function PaidAhead({ days }) {
  return (
    <ol className="bl-ahead" aria-label="Paid days">
      {days.map(d => (
        <li key={d.day} className={`is-${d.status}`} data-status={d.status}>
          <small>{d.label}</small>
          <b>{d.day}</b>
          <span>{d.status === 'paid' ? <><Check size={13} aria-hidden="true" />Paid</> : d.status === 'tonight' ? <><Clock size={13} aria-hidden="true" />Charged tonight</> : d.status === 'held' ? <><Clock size={13} aria-hidden="true" />After your card works</> : <><CircleAlert size={13} aria-hidden="true" />Not paid: no leads</>}</span>
        </li>
      ))}
    </ol>
  )
}

const CHARGE_STATUS = { paid: ['green', 'Paid'], scheduled: ['blue', 'Scheduled'], waiting: ['mute', 'Waiting'], declined: ['rose', 'Declined'], refunded: ['mute', 'Refunded'] }
const CHARGE_ICON = { lead: Wallet, plan: Layers, setup: BadgeCheck, reactivation: Upload, reactivation_delivery: Upload, dialer_month: PhoneOutgoing, dialer_overage: PhoneOutgoing }
function Charges({ rows }) {
  return (
    <ul className="bl-charges" aria-label="Charges">
      {rows.map((c, i) => {
        const [tone, word] = CHARGE_STATUS[c.status] || CHARGE_STATUS.paid
        const Icon = CHARGE_ICON[c.kind] || Wallet
        return (
          <li key={c.id} style={{ '--i': i }} data-status={c.status}>
            <span className={`bl-ch-ic is-${tone}`}><Icon size={15} aria-hidden="true" /></span>
            <span className="bl-ch-what"><b>{c.label}</b><small>{c.tonight ? 'Tonight' : String(c.at || '').replace(/, \d{1,2}(:\d\d)? (AM|PM)$/, '')}</small>{c.kind === 'lead' && c.spend != null && <small className="bl-ch-desk">{deskBreakdown('', c.spend, c.fee)}</small>}</span>
            <b className="tp-money bl-ch-amt">{money2(c.amount)}</b>
            <Chip tone={tone}>{word}</Chip>
          </li>
        )
      })}
      {rows.length === 0 && <li className="bl-ch-none">No charges yet. Your first ones show here.</li>}
    </ul>
  )
}

function CardFace({ face }) {
  return (
    <div className="bl-cardface" role="img" aria-label={`${face.brand}${face.last4 ? ` ending ${face.last4}` : ''}${face.exp ? `, expires ${face.exp}` : ''}`}>
      <span className="bl-cf-brand">{face.brand}</span>
      <span className="bl-cf-num tp-num">•••• •••• •••• {face.last4 || '••••'}</span>
      <span className="bl-cf-foot"><small>Expires</small><b className="tp-num">{face.exp || '––/––'}</b></span>
    </div>
  )
}

// Update card (the intro video says "press Update card"). P1114: real accounts get Stripe's own card fields here (StripeForms CardForm: setup_card →
// set_default_card, then card_check records brand + last 4). Sample: a note only, nothing changes.
function CardDrawer({ open, onClose, face }) {
  const note = useNote()
  const src = useDataSource()
  if (src === 'real') {
    return (
      <Drawer open={open} onClose={onClose} title={face ? 'Update card' : 'Add your card'} sub={face ? 'Your next charge uses the new card' : 'Nothing is charged until you start something'}>
        {face && <div className="bl910"><CardFace face={face} /></div>}
        {open && <CardFormInline onDone={onClose} />}
      </Drawer>
    )
  }
  return (
    <Drawer open={open} onClose={onClose} title="Update card" sub="Your next charge uses the new card"
      footer={<><button type="button" className="tp-primary fx-accent" onClick={() => { note('The secure card form opens here once billing is live. Sample only, nothing changed'); onClose() }}><CreditCard size={15} />Continue to the secure card form</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      {face && <div className="bl910"><CardFace face={face} /></div>}
      <p className="tp-sub">You type the new card on our payment provider{'’'}s secure page. We never see the full number. Days already paid stay paid; the new card is used from the next charge.</p>
    </Drawer>
  )
}

// One product's section: icon, name, what it costs, a status chip, then its own figures and buttons.
function Product({ k, icon: Icon, tone, title, sub, chip, i, className = '', children }) {
  return (
    <section className={`fx-tile b48-prod ${className}`} data-product={k} style={{ '--i': i }} aria-label={title}>
      <header className="fx-tile-h">
        <span className={`b48-ic is-${tone}`}><Icon size={17} aria-hidden="true" /></span>
        <span className="tp-grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</span>
        {chip}
      </header>
      {children}
    </section>
  )
}
// The big figures inside a section: [{ k, label, value, unit?, small?, money? }]
function Stats({ items }) {
  return (
    <dl className="b48-stats">
      {items.filter(Boolean).map(s => (
        <div key={s.k} data-stat={s.k}>
          <dt>{s.label}</dt>
          <dd><b className={s.money ? 'tp-money' : 'tp-num'}>{s.value}{s.unit && <small>{s.unit}</small>}</b>{s.small && <small>{s.small}</small>}</dd>
        </div>
      ))}
    </dl>
  )
}
function Meter({ value, of, label, level = 'ok' }) {
  const w = of > 0 ? Math.min(1, value / of) : 0
  return <div className={`b48-meter is-${level}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={of} aria-valuenow={value}><i style={{ '--w': w }} /></div>
}
const paidChip = team => <Chip tone="blue">Paid by {team}</Chip>
const stateChip = (st, on = 'On') => (st.kind === 'ending' ? <Chip tone="mute">Ends {dayWords(st.on)}</Chip> : st.kind === 'starting' ? <Chip tone="blue">From {dayWords(st.on)}</Chip> : <Chip tone="green">{on}</Chip>)

export default function Billing() {
  const { data: b } = useSampleBilling()
  const { data: appts } = useSampleAppointments()
  const { setSpend, resume, keepPlan, addCard } = useSampleActions()
  const note = useNote()
  const { hash } = useLocation()
  // P893: Results lives here now; /activity?view=results lands on it (#results)
  useEffect(() => { if (hash === '#results') document.getElementById('results')?.scrollIntoView({ block: 'start' }) }, [hash])
  const [spend, setDraft] = useState({ daily: Math.max(PAID_MIN_DAILY, dailyTotal(b.spend)) })
  const [range, setRange] = useState('week')
  const [panel, setPanel] = useState(null)
  const navigate = useNavigate()
  const [prod, setProd, closeProd] = useProductPanel()
  const manage = k => setProd(`manage-${k}`)
  const [listBusy, startList] = useStartList(setProd)
  const st = useAgentStates()
  const { has, picked } = useProducts()
  const real = useDataSource() === 'real'
  const pays = useTeamPays()
  const { data: myTeam } = useMyTeam()
  const teamTab = useTeamTab() // P1159: a Team Leader / agency owner gets money lines here; the team tools are in the Team tab
  const { data: dial } = useDialerSide().useDialer()
  const bills = useMyBills()   // P1157: real only (my_bills); sample builds both sections below

  const leads = has('leads')
  const own = has('reactivation')
  const svc = has('servicing')
  const nothing = picked.length === 0
  const n = b.nightNow
  const noCard = leads && b.card && !b.card.onFile && b.products !== 'servicing'
  const tb = teamBook(b)
  const tier = tb ? { ...planOf(b), monthly: tb.tiers[0]?.monthly ?? planOf(b).monthly } : planOf(b)
  const daily = dailyTotal(b.spend)
  const unpaid = leads && n ? n.ahead.find(d => d.status === 'failed') : null
  const face = cardOf(b.card)
  const team = pays?.team || ''
  const teamPays = k => !!team && paysFor(pays, k)
  // Without Fresh leads there's no nightly lead spend: no tonight row and no lead-spend lines (P990).
  const rows = leads ? chargesOf(b) : chargesOf(b).filter(c => c.kind !== 'lead' && !c.tonight)
  const svcP = servicingParts(b.clients?.total || 0, tb ? { ...PRICES, servicingOnly: tb.servicingOnly ?? PRICES.servicingOnly } : PRICES)
  const dsub = dial && !dial.unavailable && dial.subscription && dial.subscription.status !== 'ended' ? dial.subscription : null
  const du = usageOf(dial?.usage)
  const dialerOn = !!dsub
  const night = leads && n ? n.tonight : null
  const spendM = spendMonth(daily, LEAD_FEE)
  const lds = stateOf(b, 'leads'), svs = stateOf(b, 'servicing'), rxs = stateOf(b, 'reactivation')
  const monthlyNames = [leads && 'Fresh leads', svc && 'Servicing'].filter(Boolean).join(' and ')

  // ?edit=1 (the phone's Change spend) opens the spend drawer, or Servicing's.
  const [sp] = useSearchParams()
  const wantEdit = sp.get('edit') === '1'
  useEffect(() => { if (!wantEdit) return; if (leads) setPanel('spend'); else if (svc) setProd('manage-servicing') }, [wantEdit, leads, svc]) // eslint-disable-line react-hooks/exhaustive-deps

  const openCard = () => { if (real) { setPanel('card'); return } addCard(); note(`Card added. Your ${firstDays()} ${SETTINGS.daysAhead === 1 ? 'is' : 'are'} charged tonight. Sample only`) }
  const save = () => {
    if (!spendOk('paid', spend)) return
    // P1118: real = lead_product_set; the new spend starts tomorrow and is charged tonight. A refusal shows its own note.
    if (real) { Promise.resolve(setSpend(spend)).then(ok => { if (ok) note(`Lead spend set to ${money(dailyTotal(spend))} a day from tomorrow. It's charged each night, ${SETTINGS.daysAhead} days ahead`) }); return }
    setSpend(spend)
    note(`Lead spend set to ${money(dailyTotal(spend))} a day. Starts with the next unpaid day. Sample only, nothing was charged`)
  }

  // P1157: everything monthly is ONE bill on one date (the first monthly thing sets it); the agency owner's team fee
  // rides on it. The Dialer + Text campaign is the Weekly section.
  const feeItem = bills?.monthly?.items?.find(x => x.key === 'team_fee')
  const nextBill = bills?.monthly?.next ? dayOf(bills.monthly.next) : b.nextBill
  const month = thisMonth({
    fresh: leads ? { monthly: tier.monthly, nextBill, paused: !!b.paused || !!noCard, spendMonth: spendM, paidByTeam: teamPays('leads_monthly') } : null,
    servicing: svc ? { monthly: svcP.total, nextBill, paidByTeam: teamPays('servicing') } : null,
    teamFee: feeItem ? { monthly: feeItem.cents / 100 } : null,
    nextBill,
    team,
  })
  const week = thisWeek(dsub, { minutes: dial?.usage?.minutes, texts: dial?.texts?.sent, texting: !!dial?.texting_live, team: teamPays('dialer') ? team : '' })
  const dt = textsOf(dial?.texts)
  // The card tile's next charge (a day, never a time).
  const nextCharge = leads && night
    ? (unpaid
      ? { big: `${unpaid.day} not paid`, sub: `We try again in the morning. ${unpaid.day} brings no new leads until it goes through` }
      : b.paused ? { big: 'Paused', sub: 'No lead spend is charged while you’re paused' }
        : { big: money2(night.total), sub: `Tonight · lead spend for ${n.forDay}${night.credit > 0 ? ` · ${money(night.credit)} credit used` : ''}` })
    : (leads || svc) && nextBill ? { big: nextBill, sub: `${monthlyNames}, monthly` }
      : week && !week.team ? { big: money2(week.next), sub: `${PLAN_NAME}, ${week.day}` }
        : null

  // The products they don't have, each with its Add.
  const adds = [
    !own && { k: 'own', icon: Upload, tone: 'teal', title: 'Uploaded leads', line: `Free to upload · campaigns run on the ${PLAN_NAME}, no charge per appointment`, act: <button type="button" className={nothing ? 'tp-primary fx-accent' : 'tp-btn ov-ghost'} disabled={listBusy} onClick={startList} data-add="own"><Upload size={15} aria-hidden="true" />{nothing ? 'Upload your own leads' : 'Add'}</button> },
    !leads && lds.kind !== 'starting' && { k: 'leads', icon: PhoneIncoming, tone: 'blue', title: 'Fresh leads', line: `${money(tier.monthly)} a month + your daily lead spend (+10%) · ${money(setupOf(b))} setup`, act: <button type="button" className="tp-btn ov-ghost" onClick={() => setProd('leads')} data-add="leads"><Plus size={15} aria-hidden="true" />Add</button> },
    !svc && svs.kind !== 'starting' && { k: 'servicing', icon: ShieldCheck, tone: 'green', title: 'Servicing', line: `${money(svcP.base)} a month up to ${PRICES.servicingBase} clients · +${money(svcP.blockPrice)} per extra ${svcP.step}`, act: <button type="button" className="tp-btn ov-ghost" onClick={() => setProd('servicing')} data-add="servicing"><Plus size={15} aria-hidden="true" />Add</button> },
    !dialerOn && dial && !dial.unavailable && { k: 'dialer', icon: PhoneOutgoing, tone: 'violet', title: PLAN_NAME, line: `${dUsd(weekCents(dial.price || {}))} a week · ${includesLine(dial.price || {})} · uploading leads included`, act: <Link to={paths.dialer()} className="tp-btn ov-ghost" data-add="dialer"><Plus size={15} aria-hidden="true" />Start</Link> },
  ].filter(Boolean)
  // Half-width sections (Uploaded leads, Servicing): with an odd count the last one takes the whole row.
  const halves = [(own || rxs.kind === 'starting') && 'own', (svc || svs.kind === 'starting') && 'servicing'].filter(Boolean)
  const half = k => (halves.length % 2 && halves.at(-1) === k ? 'fx-s12' : 'fx-s6')
  let i = 3

  return (
    <div className="tp-page fx-page fx-grid bl910 b48">
      {/* P1119: a declined night shows as the shell's banner on every page (SpendFailed.jsx), so not again here. */}
      {noCard && (
        <section className="fx-tile fx-s12 sp-alert" style={{ '--i': 0 }} role="alert">
          <span className="tp-grow"><b>Add a card to start your Fresh leads</b><small>We charge your {firstDays()} when it{'’'}s on, then each evening the next day. It shows as OHVARA LEADS.</small></span>
          <button type="button" className="tp-primary fx-accent" onClick={openCard}><CreditCard size={15} />Add card</button>
        </section>
      )}

      {/* P1157 Weekly: the Dialer + Text campaign, this week's hours and texts, the next weekly charge */}
      <section className="fx-tile is-fill fx-s4 b48-month b48-week" style={{ '--i': 0 }} aria-label="Weekly" data-week={week ? week.status : 'none'}>
        <header className="fx-tile-h"><span className="tp-grow"><h2>Weekly</h2><p>{week ? `${PLAN_NAME} · every ${week.day}` : 'Nothing weekly yet'}</p></span><SampleTag /></header>
        {week ? (
          <>
            <div className="b48-month-top">
              <b className="fx-huge tp-money" data-week-next>{week.team ? '$0' : money2(week.next)}</b>
              <span className="b48-month-side"><small>{week.status === 'canceling' ? 'Ends' : 'Next charge'}</small><b>{week.status === 'canceling' ? shortDay(dsub.cancel_at) : `${week.day}, ${shortDay(dsub.period_end)}`}</b></span>
            </div>
            <ul className="b48-lines">
              <li data-line="plan"><span className="tp-grow"><b>{PLAN_NAME}</b><small>{week.team ? `Paid by ${week.team}` : week.status === 'past_due' ? 'Payment didn’t go through' : 'Every week'}</small></span><b className="tp-money">{week.team ? '$0' : money2(week.price)}</b></li>
              {week.extra > 0 && <li data-line="extra"><span className="tp-grow"><b>Extra this week</b><small>Added to the next weekly charge</small></span><b className="tp-money">{money2(week.extra)}</b></li>}
            </ul>
            <Meter value={du.pct} of={100} label={`${du.line} this week`} level={du.level} />
            {week.texting ? <Meter value={dt.pct} of={100} label={`${dt.line} this week`} level={dt.level} /> : <p className="fx-calm" data-row="texts-soon">{TEXTS_SOON}. Until then only the Dialer works.</p>}
            <div className="tp-row tp-wrap"><Link to={paths.dialer()} className="tp-btn ov-ghost"><PhoneOutgoing size={15} />Open the Dialer</Link></div>
          </>
        ) : (
          <>
            <p className="fx-calm">{PLAN_NAME}: <span className="tp-money">{dUsd(weekCents(dial?.price || {}))}</span> a week, {includesLine(dial?.price || {})}. Uploading leads is included.</p>
            {dial && !dial.unavailable && <div className="tp-row tp-wrap"><Link to={paths.dialer()} className="tp-btn ov-ghost" data-add="dialer-week"><Plus size={15} />Start</Link></div>}
          </>
        )}
      </section>

      {/* P1157 Monthly: one bill on one date: Fresh leads, Servicing (+ extra clients), the team fee. Lead spend is nightly. */}
      <section className="fx-tile is-fill is-blue fx-s4 b48-month" style={{ '--i': 1 }} aria-label="Monthly" data-lines={month.lines.length}>
        <header className="fx-tile-h"><span className="tp-grow"><h2>Monthly</h2><p>{month.lines.length ? `One bill${nextBill ? `, next on ${nextBill}` : ''} · no contract` : 'Nothing monthly yet'}</p></span></header>
        <div className="b48-month-top">
          <b className="fx-huge tp-money" data-total>{money(Math.round(bills?.monthly ? bills.monthly.total_cents / 100 : month.bill))}</b>
          <span className="b48-month-side">{nextBill && month.bill > 0 ? <><small>Next bill</small><b>{nextBill}</b></> : <><small>You pay</small><b>Only what you start</b></>}</span>
        </div>
        {month.lines.length > 0 && (
          <ul className="b48-lines">
            {month.lines.map(l => (
              <li key={l.key} data-line={l.key}>
                <span className="tp-grow"><b>{l.label}</b><small>{l.team ? `Paid by ${l.team}` : l.when}</small></span>
                <b className="tp-money">{l.team ? '$0' : `${l.estimate ? '~' : ''}${money(Math.round(l.amount || 0))}`}</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* The card on file, with change, and the next charge */}
      <section className="fx-tile fx-s4 bl-pay b48-card" style={{ '--i': 2 }} aria-label="Card on file">
        <header className="fx-tile-h"><span className="tp-grow"><h2>Card on file</h2><p>{face ? 'Shows on your statement as OHVARA LEADS' : 'No card yet'}</p></span></header>
        {face ? <CardFace face={face} /> : <p className="fx-calm">{leads ? 'Fresh leads start once a card is on file.' : 'Add a card before you start a product or upload a list.'}</p>}
        {face && nextCharge && <div className="bl-next" data-row="next"><small>Next charge</small><b className="tp-money">{nextCharge.big}</b><span>{nextCharge.sub}</span></div>}
        <div className="tp-row tp-wrap">
          {face
            ? <button type="button" className="tp-btn ov-ghost" onClick={() => setPanel('card')}><CreditCard size={15} />Update card</button>
            : <button type="button" className="tp-primary fx-accent" onClick={openCard}><CreditCard size={15} />Add card</button>}
        </div>
      </section>

      {/* Fresh leads: monthly fee, daily lead spend + 10%, paid 4 days ahead, the go-live day, spend and pause */}
      {(leads || lds.kind === 'starting') && (
        <Product k="leads" icon={PhoneIncoming} tone="blue" title="Fresh leads" i={i++} className="fx-s12 b48-fresh"
          sub={`${money(tier.monthly)} a month + your daily lead spend, plus the ${feeWords} (10%)`}
          chip={teamPays('leads_monthly') ? paidChip(team) : b.cancel ? <Chip tone="mute">Ending {b.cancel.on}</Chip> : b.paused ? <Chip tone="mute">Paused</Chip> : noCard ? <Chip tone="mute">No card</Chip> : unpaid ? <Chip tone="rose">Fix card</Chip> : stateChip(lds, 'Running')}>
          <div className="b48-fresh-body">
            <div className="b48-fresh-main">
              <Stats items={[
                { k: 'monthly', label: 'Monthly fee', value: teamPays('leads_monthly') ? 'Team pays' : money(tier.monthly), unit: teamPays('leads_monthly') ? '' : ' / mo', money: true, small: b.nextBill ? `Next on ${b.nextBill}` : 'Each month' },
                { k: 'spend', label: 'Daily lead spend', value: money(daily), unit: ' / day', money: true, small: <>+ {money2(nightlyFor('paid', daily).fee)} {feeWords} <DeskInfo rate={LEAD_FEE} label="" /></> },
                { k: 'month', label: 'About a month', value: money(spendM), money: true, small: 'Lead spend + booking desk' },
              ]} />
              {b.pending && <p className="b48-note" data-row="pending">{b.pending.starts}</p>}
              <dl className="b48-facts">
                <div data-row="states"><dt><MapPin size={14} aria-hidden="true" />Your states</dt><dd>{statesText(st.states)}{st.waiting ? ` · changing ${stateDayWords(st.waiting.starts)}` : ''}</dd></div>
                <div data-row="hours"><dt><Clock3 size={14} aria-hidden="true" />Your hours</dt><dd>{liveHoursText(b.take.hours)}</dd></div>
              </dl>
              <div className="tp-row tp-wrap b48-acts">
                <button type="button" className="tp-primary fx-accent" data-act="spend" onClick={() => setPanel('spend')}><SlidersHorizontal size={15} />Change daily spend</button>
                {b.paused
                  ? <button type="button" className="tp-btn ov-ghost" onClick={() => { resume(); note('Resumed. New leads start tomorrow') }}><PlayCircle size={15} />Resume</button>
                  : <button type="button" className="tp-btn ov-ghost" data-act="pause" onClick={() => setPanel('pause')} disabled={!!b.cancel}><PauseCircle size={15} />Pause</button>}
                <button type="button" className="tp-btn ov-ghost" data-open="states" onClick={() => setPanel('states')}><MapPin size={15} />Your states</button>
                <Link to={`${paths.settings()}?tab=calls`} className="tp-btn ov-ghost"><Clock3 size={15} />Your hours</Link>
                {lds.kind === 'ending' && <button type="button" className="tp-btn ov-ghost" onClick={() => manage('leads')} data-keep="leads">Keep Fresh leads</button>}
                {lds.kind === 'on' && picked.length > 1 && canRemove(b, 'leads') && <button type="button" className="pr-quiet" onClick={() => manage('leads')} data-manage="leads">Remove Fresh leads</button>}
              </div>
            </div>
            <div className="b48-fresh-ahead">
              <h3 className="b48-h3">Paid ahead</h3>
              {/* P1135: until the first live day, the day the leads start (the day only, never a time) */}
              <GoLiveNote />
              {n && <PaidAhead days={n.ahead} />}
              <p className="pb-note">{aheadLine(SETTINGS.daysAhead)} Each evening we charge one more day, {SETTINGS.daysAhead} days out. If a card is declined, the paid days still run; a day that isn{'’'}t paid by the time it starts brings no new leads. Spend a day didn{'’'}t use comes off the next charge.</p>
              {b.paused && <div className="sp-paused"><b>Paused {b.paused.until ? `until ${b.paused.until}` : 'until you resume'}</b><small>{b.paused.until ? 'It resumes by itself. We remind you 2 days before.' : 'New leads start the day after you resume.'}</small>
                {b.paused.until && <span className="tp-row tp-wrap"><button type="button" className="tp-btn ov-ghost" onClick={() => setPanel('pause')}>Extend</button></span>}</div>}
              {b.cancel && <div className="sp-paused"><b>{monthlyNames || 'Everything'} end {b.cancel.on}</b><small>Changed your mind? Nothing stops until then.</small><button type="button" className="tp-primary fx-accent fx-self" onClick={() => { keepPlan(); note('Welcome back. Nothing changes') }}>Keep everything</button></div>}
            </div>
          </div>
        </Product>
      )}

      {/* Uploaded leads: per appointment or hot lead, this month's count and total */}
      {(own || rxs.kind === 'starting') && (
        <Product k="own" icon={Upload} tone="teal" title="Uploaded leads" i={i++} className={half('own')}
          sub={`Free to upload. Campaigns run on the ${PLAN_NAME}, no charge per appointment`}
          chip={stateChip(rxs)}>
          <Stats items={[
            { k: 'price', label: 'Each appointment or hot lead', value: '$0', money: true, small: `Included in the ${PLAN_NAME}` },
            { k: 'plan', label: PLAN_NAME, value: week ? 'On' : 'Off', small: week ? `Every ${week.day}` : 'Start it to run campaigns' },
          ]} />
          <div className="tp-row tp-wrap b48-acts">
            <button type="button" className="tp-primary fx-accent" disabled={listBusy} onClick={startList} data-import="own"><Upload size={15} aria-hidden="true" />Import leads</button>
            {rxs.kind === 'on' && canRemove(b, 'reactivation') && <button type="button" className="pr-quiet" onClick={() => manage('reactivation')} data-manage="reactivation">Remove uploaded leads</button>}
          </div>
        </Product>
      )}

      {/* Servicing: monthly + blocks of 100, client count */}
      {(svc || svs.kind === 'starting') && (
        <Product k="servicing" icon={ShieldCheck} tone="green" title="Servicing" i={i++} className={half('servicing')}
          sub={`${money(svcP.base)} a month up to ${PRICES.servicingBase} clients, then ${money(svcP.blockPrice)} for each extra ${svcP.step}`}
          chip={teamPays('servicing') ? paidChip(team) : stateChip(svs)}>
          <Stats items={[
            { k: 'monthly', label: 'Monthly', value: teamPays('servicing') ? 'Team pays' : money(svcP.total), unit: teamPays('servicing') ? '' : ' / mo', money: true, small: svcP.blocks ? `${money(svcP.base)} + ${svcP.blocks} × ${money(svcP.blockPrice)}` : 'No extra blocks' },
            { k: 'clients', label: 'Clients', value: svcP.clients, small: svcP.room ? `Room for ${svcP.room} at this price` : 'All your clients' },
          ]} />
          {svcP.room && <Meter value={svcP.clients} of={svcP.room} label={`${svcP.clients} of ${svcP.room} clients`} level={svcP.clients >= svcP.room ? 'warn' : 'ok'} />}
          <div className="tp-row tp-wrap b48-acts">
            <button type="button" className="tp-btn ov-ghost" onClick={() => manage('servicing')} data-manage="servicing">{svs.kind === 'ending' ? 'Keep Servicing' : 'Change'}</button>
            <Link to={paths.clients()} className="tp-btn ov-ghost"><Users size={15} />Your clients</Link>
          </div>
        </Product>
      )}

      {/* Team / agency: who pays for what (P1120 team prices, P1131 agencies) */}
      {(
        <section className="fx-tile fx-s12 b48-team" style={{ '--i': i++ }} aria-label="Team">
          <header className="fx-tile-h"><span className="b48-ic is-blue"><Users size={17} aria-hidden="true" /></span><span className="tp-grow"><h2>Team</h2><p>{teamTab.show ? 'What your team costs you. Agents, invites and what you pay for are in the Team tab.' : team ? `Who pays for what: ${team} or you` : myTeam?.leader && myTeam?.team?.kind === 'house' ? `You lead ${myTeam.team.name}. No team fee.` : 'Your team, or start your own'}</p></span></header>
          {team && (
            <ul className="b48-who" aria-label="Who pays">
              {[leads && ['leads_monthly', 'Fresh leads monthly fee'], leads && ['leads_spend', 'Fresh leads lead spend'], svc && ['servicing', 'Servicing'], dialerOn && ['dialer', PLAN_NAME]].filter(Boolean).map(([k, label]) => (
                <li key={k} data-pays={k}><span className="tp-grow">{label}</span>{teamPays(k) ? <Chip tone="blue">{team}</Chip> : <Chip tone="mute">You</Chip>}</li>
              ))}
            </ul>
          )}
          {teamTab.show
            ? <TeamMoneyLines />
            : <div className="b48-team-cards">{real && <TeamCard />}<TeamPaysCard /><StartTeamCard /></div>}
        </section>
      )}

      {/* What they don't have yet, one Add each */}
      {adds.length > 0 && (
        <section className="fx-tile fx-s12 b48-add" style={{ '--i': i++ }} aria-label="Add a product">
          <header className="fx-tile-h"><span className="tp-grow"><h2>{nothing ? 'Start something' : 'Add a product'}</h2><p>Pay only for what you use. Nothing to sign; stop any time.</p></span></header>
          <ul className="b48-adds">
            {adds.map(a => (
              <li key={a.k} data-add-row={a.k}>
                <span className={`b48-ic is-${a.tone}`}><a.icon size={16} aria-hidden="true" /></span>
                <span className="tp-grow"><b>{a.title}</b><small>{a.line}</small></span>
                {a.act}
              </li>
            ))}
          </ul>
        </section>
      )}

      {leads && (
        <section className="fx-tile fx-s12 bl-results" id="results" style={{ '--i': i++ }} aria-label="Results">
          <header className="fx-tile-h"><span className="tp-grow"><h2>Results</h2><p>What your lead spend bought</p></span><Seg label="Range" value={range} onChange={setRange} options={[{ key: 'week', label: 'This week' }, { key: 'month', label: 'This month' }]} /></header>
          <ResultTiles rows={b.bought[range]} />
        </section>
      )}

      <section className={`fx-tile ${leads || svc ? 'fx-s8' : 'fx-s12'} bl-ch`} style={{ '--i': i++ }} aria-label="Charges">
        <header className="fx-tile-h"><span className="tp-grow"><h2>Charges</h2><p>Every charge to your card, newest first{setupOf(b) && (leads || svc) ? `. The ${money(setupOf(b))} setup fee is once per account` : ''}</p></span></header>
        <Charges rows={rows} />
      </section>

      {(leads || svc) && (
        <section className="fx-tile fx-s4 sp-acts" style={{ '--i': i }} aria-label="Pause or cancel">
          <header className="fx-tile-h"><span className="tp-grow"><h2>Pause or cancel</h2><p>Month to month. Stop any time</p></span></header>
          <ul className="tp-list">
            {leads && <li><button type="button" className="fx-mrow" onClick={() => setPanel('pause')} disabled={!!b.cancel}><PauseCircle size={17} aria-hidden="true" /><span className="tp-grow"><b>{b.paused ? 'Change the pause' : 'Pause Fresh leads'}</b><small>Holidays, a full calendar, a break</small></span></button></li>}
            <li><Link to={paths.messages()} className="fx-mrow"><MessageSquare size={17} aria-hidden="true" /><span className="tp-grow"><b>Message Ohvara support</b><small>About your spend, your bill, anything</small></span></Link></li>
            <li><button type="button" className="fx-mrow" data-act="cancel" onClick={() => setPanel('cancel')} disabled={!!b.cancel}><LogOut size={17} aria-hidden="true" /><span className="tp-grow"><b>Cancel {monthlyNames}</b><small>Unspent credit is refunded{setupOf(b) ? `; the ${money(setupOf(b))} setup fee isn’t` : ''}</small></span></button></li>
          </ul>
        </section>
      )}

      <Drawer open={panel === 'spend'} onClose={() => setPanel(null)} title="Change daily spend" sub={`Now ${money(daily)} a day. Fresh leads stays ${money(tier.monthly)} a month at any spend`}>
        <div className="bl910">
          <SpendEditor tier={tier} daily={dailyTotal(spend)} onDaily={d => setDraft({ daily: d })} dirty={dailyTotal(spend) !== daily} ok={spendOk('paid', spend)}
            onSave={() => { save(); setPanel(null) }} onReset={() => setDraft({ daily: Math.max(PAID_MIN_DAILY, daily) })} forDay={n?.forDay} />
          <p className="pb-note bl-edit-cancel">Want a break? <button type="button" className="tp-link" onClick={() => setPanel('pause')} disabled={!!b.cancel}>Pause Fresh leads</button></p>
        </div>
      </Drawer>
      <ProductDrawers panel={prod} close={closeProd} />
      <StatesDrawer open={panel === 'states'} onClose={() => setPanel(null)} />
      <CardDrawer open={panel === 'card'} onClose={() => setPanel(null)} face={face} />
      <PauseDrawer open={panel === 'pause'} onClose={() => setPanel(null)} appts={appts} />
      <CancelDrawer open={panel === 'cancel'} onClose={() => setPanel(null)} b={b} what={monthlyNames || 'everything'} onPause={() => setPanel('pause')} onTalk={() => navigate(paths.messages())} />
    </div>
  )
}
