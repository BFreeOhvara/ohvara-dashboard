import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PhoneIncoming, ShieldCheck, RotateCcw, Loader2, CircleAlert, ArrowRight, CreditCard, ExternalLink, X } from 'lucide-react'
import { useSampleActions, useDataSource } from './data'
import { Drawer, Seg, useNote } from './kit'
import { paths } from './paths'
import { useProducts } from './useProducts'
import { PRODUCTS } from '../lib/products.js'
import { PRICES, bandText, tierFor, SETTINGS } from '../lib/priceBook.js'
import { DeskInfo } from '../components/agent/DeskInfo'
import { SignupDetails } from '../components/agent/SignupDetails'
import { emptyDetails, fromSaved, detailsMissing, NOT_TAKING } from '../lib/signupDetails'
import { isNativeApp, openExternal, webUrl } from '../lib/native'
import { FirstRun } from './DataState'
import { useUpgradeNudge, nudgeLine, NUDGE_ASK } from '../hooks/useUpgradeNudge'
import { stateOf, costOf, canRemove, removeWords, quoteLines, aheadLines, thenSentence, cents, dayWords, bandRange, clampDaily, failWords, addResultWords } from './productsView'
import '../components/agent/signupCheckout.css'
import './bill910.css'
import './products955.css'

// P955 — Billing → Your products: Leads, Servicing, Reactivation, in any mix. Each shows its one-liner, its price and
// its state: On (what it costs), Not added (Add) or Ends <date> (Keep). Remove is a quiet text button with a confirm:
// Leads and Servicing end on the next bill date, Reactivation at once (lists already started keep texting). Adding
// Servicing or Leads opens a drawer with the server's quote (productsView.js quoteLines) and Pay; Leads also asks the
// sign-up details (states, hours, live transfers) and saves them first. Reactivation is free to add and takes them to
// Leads → Import leads. Sample: nothing is charged (?pay=declined previews a declined card).

const sampleWords = src => (src === 'sample' ? ' Sample only, nothing was charged.' : '')

// P1114: the card is asked for at the moment something is turned on: Stripe's own fields (StripeForms CardForm:
// agent-billing setup_card → Payment Element → set_default_card), then lead-spend card_check records brand + last 4.
const CardForm = lazy(() => import('../components/agent/StripeForms').then(m => ({ default: m.CardForm })))

// The secure card form, open. onDone runs after the card is saved (real: card_check + reload) or on Cancel.
export function CardFormInline({ onDone }) {
  const { cardSaved } = useSampleActions()
  const note = useNote()
  return (
    <Suspense fallback={<p className="pb-note"><Loader2 size={15} className="animate-spin" aria-hidden="true" /> Opening the secure card form…</p>}>
      <CardForm onCancel={onDone} onSaved={async () => { await cardSaved?.(); note('Card saved'); onDone() }} />
    </Suspense>
  )
}

// The card step inside a Start drawer: nothing when a card is on file, else Add your card (the secure form opens
// in place). Sample: Add your card fills in a sample card.
export function CardStep({ line = 'Add a card to start. Nothing is charged until you press Pay.' }) {
  const { b } = useProducts()
  const { addCard } = useSampleActions()
  const src = useDataSource()
  const note = useNote()
  const [adding, setAdding] = useState(false)
  if (b.card?.onFile && !adding) return null
  return (
    <div className="pr-card" data-step="card">
      {adding ? <CardFormInline onDone={() => setAdding(false)} /> : <>
        <p className="pb-note">{line}</p>
        <button type="button" className="tp-btn ov-ghost" onClick={() => {
          if (src === 'sample') { addCard?.(); note('Card added. Sample only'); return }
          setAdding(true)
        }}><CreditCard size={15} aria-hidden="true" />Add your card</button>
      </>}
    </div>
  )
}

// P1114: every Start opens Billing with that product's drawer. In the phone app nothing is sold (P775): it opens the
// Ohvara website's Billing page instead.
const billingAdd = product => `${paths.billing()}?add=${product}`
export function StartLink({ product, className = 'tp-btn ov-ghost', children }) {
  if (isNativeApp()) {
    return (
      <button type="button" className={className} data-start={product}
        onClick={() => openExternal(webUrl(billingAdd(product)))}>{children}<ExternalLink size={14} aria-hidden="true" /></button>
    )
  }
  return <Link to={billingAdd(product)} className={className} data-start={product}>{children}</Link>
}

// The quote as rows under "What you pay today"; the last is the total, then one line on what comes next.
function QuoteRows({ q, err }) {
  if (err) return <p className="pr-err" role="alert"><CircleAlert size={15} aria-hidden="true" />{err}</p>
  if (!q) return <div className="pr-quote" aria-busy="true"><span className="pr-skel" style={{ height: 14, width: '70%' }} /><span className="pr-skel" style={{ height: 14, width: '50%' }} /></div>
  const then = thenSentence(q)
  return (
    <section className="pr-pay" aria-labelledby="pr-pay-h" data-testid="pr-pay-today">
    <b className="pr-h" id="pr-pay-h">What you pay today</b>
    <dl className="pr-quote" data-testid="pr-quote">
      {quoteLines(q).map(r => (
        <div key={r.key} className={`pr-q${r.key === 'total' ? ' is-total' : ''}`} data-line={r.key}>
          <dt>{r.label}{r.sub && <small>{r.sub}</small>}</dt>
          <dd className="tp-money">{cents(r.cents)}</dd>
        </div>
      ))}
    </dl>
    {aheadLines(q).length > 0 && (
      <ul className="pr-ahead" data-testid="pr-ahead">
        {aheadLines(q).map(l => <li key={l.key} data-line={l.key}>{l.text}</li>)}
      </ul>
    )}
    {then && <p className="pr-renew" data-testid="pr-renew">{then}</p>}
    </section>
  )
}

// The server's quote for what's picked, a moment after it stops changing. A stale one reads as loading.
function useQuote(open, args) {
  const { quoteProduct } = useSampleActions()
  const key = open ? JSON.stringify(args) : ''
  const [got, setGot] = useState({ key: '', q: null, err: '' })
  useEffect(() => {
    if (!key) return undefined
    let live = true
    const id = setTimeout(() => {
      Promise.resolve(quoteProduct(JSON.parse(key)))
        .then(q => { if (live) setGot({ key, q, err: '' }) })
        .catch(e => { if (live) setGot({ key, q: null, err: failWords(e).replace(' Nothing was charged.', '') }) })
    }, 250)
    return () => { live = false; clearTimeout(id) }
  }, [key, quoteProduct])
  return got.key === key ? got : { q: null, err: '' }
}

// Pay: busy, the error words, and the note when it went through.
function usePay(label, onDone) {
  const { addProduct } = useSampleActions()
  const note = useNote()
  const src = useDataSource()
  const [st, setSt] = useState({ busy: false, err: '' })
  const pay = async (args, before) => {
    setSt({ busy: true, err: '' })
    try {
      if (before) await before()
      const r = await addProduct(args)
      const w = addResultWords(r, label)
      if (!w.ok) { setSt({ busy: false, err: w.text }); return }
      setSt({ busy: false, err: '' })
      note(`${w.text}${sampleWords(src)}`)
      onDone()
    } catch (e) {
      setSt({ busy: false, err: failWords(e) })
    }
  }
  return [st, pay, () => setSt({ busy: false, err: '' })]
}

function PayButton({ busy, q, ok, onPay }) {
  return (
    <button type="button" className="tp-primary fx-accent" disabled={!ok || busy || !q} onClick={onPay} data-testid="pr-pay">
      {busy ? <><Loader2 size={15} className="animate-spin" aria-hidden="true" />Paying…</> : q ? `Pay ${cents(q.total_cents)} today` : 'Pay'}
    </button>
  )
}


export function ServicingDrawer({ open, onClose }) {
  const { b, picked } = useProducts()
  const quote = useQuote(open, { product: 'servicing' })
  const [st, pay, reset] = usePay('Servicing', onClose)
  const [was, setWas] = useState(open)
  if (open !== was) { setWas(open); if (open) reset() }
  const noCard = b.card && !b.card.onFile
  return (
    <Drawer open={open} onClose={onClose} title={picked.length ? 'Add Servicing' : 'Start Servicing'} sub={PRODUCTS.servicing.line}
      footer={<><PayButton busy={st.busy} q={quote.q} ok={!noCard} onPay={() => pay({ product: 'servicing' })} /><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <ul className="pr-facts">
        <li>{PRODUCTS.servicing.price}, up to {PRICES.servicingBase} clients. Then <span className="tp-money">${PRICES.servicingStepPrice}</span> a month for each {PRICES.servicingStep} more.</li>
        <li>Payments, changes and cancellations: our team calls your clients and keeps their policies on the books.</li>
        <li>Month to month. Remove it any time; it ends on your next bill date.</li>
      </ul>
      {noCard && <CardStep />}
      {st.err && <p className="pr-err" role="alert"><CircleAlert size={15} aria-hidden="true" />{st.err}</p>}
      <QuoteRows q={quote.q} err={quote.err} />
    </Drawer>
  )
}

// Add Leads: the daily spend (P1116: one plan, one $50-$500 slider; a band picker only if a book has several plans),
// the sign-up details, the quote, Pay.
export function LeadsDrawer({ open, onClose }) {
  const { b, picked } = useProducts()
  const { loadDetails, saveDetails } = useSampleActions()
  const [tier, setTier] = useState(() => tierFor(null).key)
  const [daily, setDaily] = useState(100)
  const [details, setDetails] = useState(() => emptyDetails())
  const [notTaking, setNotTaking] = useState(NOT_TAKING)
  const [st, pay, reset] = usePay('Leads', onClose)
  const [was, setWas] = useState(open)
  if (open !== was) { setWas(open); if (open) reset() }
  const t = tierFor(tier)
  const { lo, hi } = bandRange(t)
  const v = clampDaily(t, daily)
  const quote = useQuote(open, { product: 'leads', tier, daily: v })
  const missing = detailsMissing(details, notTaking)
  const noCard = b.card && !b.card.onFile

  // What they already saved fills the form back in.
  useEffect(() => {
    if (!open) return undefined
    let live = true
    Promise.resolve(loadDetails?.()).then(d => {
      if (!live || !d) return
      if (Array.isArray(d.notTaking)) setNotTaking(d.notTaking)
      setDetails(cur => fromSaved(d, cur))
    }).catch(() => {})
    return () => { live = false }
  }, [open, loadDetails])

  const pick = k => { setTier(k); setDaily(d => clampDaily(tierFor(k), d)) }
  return (
    <Drawer open={open} onClose={onClose} title={picked.length ? 'Add Leads' : 'Start Leads'} sub={PRODUCTS.leads.line}
      footer={<><PayButton busy={st.busy} q={quote.q} ok={missing.length === 0 && !noCard} onPay={() => pay({ product: 'leads', tier, daily: v }, () => saveDetails(details))} /><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <div className="bl910 pr-leads">
        <div className="pr-tiers">
          <b className="pr-h">Your plan</b>
          {!PRICES.oneTier && <Seg role="radiogroup" label="Plan" value={tier} onChange={pick} options={PRICES.tiers.map(x => ({ key: x.key, label: x.label }))} />}
          <p className="pr-tier-l"><span>{PRICES.oneTier ? `${t.label}, any spend from $${t.from} to $${t.to} a day` : `${t.label}: ${bandText(t)}`}</span><b className="tp-money">${t.monthly.toLocaleString('en-US')}<small> a month</small></b></p>
        </div>
        <div className="bl-spend">
          <div className="bl-spend-h">
            <label htmlFor="pr-daily">Daily lead spend</label>
            <b className="tp-money" aria-live="polite">${v}<small> / day</small></b>
          </div>
          <input id="pr-daily" className="pb-range bl-range" type="range" min={lo} max={hi} step={5} value={v}
            style={{ '--w': hi > lo ? (v - lo) / (hi - lo) : 0 }} aria-valuetext={PRICES.oneTier ? `$${v} a day` : `$${v} a day, ${t.label} plan`} onChange={e => setDaily(Number(e.target.value))} />
          <div className="bl-spend-scale" aria-hidden="true"><small>${lo}</small><small>${hi}</small></div>
          <p className="pb-note">Charged each night, {SETTINGS.daysAhead} days ahead. Change it any time in Billing. <DeskInfo rate={PRICES.leadFee} /></p>
        </div>
      </div>
      <SignupDetails value={details} onChange={setDetails} notTaking={notTaking} missing={missing} />
      {missing.length > 0 && (
        <div className="sc-miss" data-testid="pr-missing"><b>Before you pay</b><ul>{missing.map(m => <li key={m.key + m.text}>{m.text}</li>)}</ul></div>
      )}
      {noCard && <CardStep />}
      {st.err && <p className="pr-err" role="alert"><CircleAlert size={15} aria-hidden="true" />{st.err}</p>}
      {/* P1114b: what they pay today sits last, right above Pay */}
      <QuoteRows q={quote.q} err={quote.err} />
      <p className="pb-note" data-line="leads-start">Leads start once your first payment goes through.</p>
    </Drawer>
  )
}

// Import leads: opens Leads → Import leads when Your own leads is on. P1114: adding it needs a card on file first; without
// one it opens the Your own leads drawer on Billing (card, then add). Drafts stay free; Start list keeps its card check.
function useStartList(onAdd) {
  const { addProduct } = useSampleActions()
  const { has, b } = useProducts()
  const navigate = useNavigate()
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const go = () => navigate(`${paths.leads()}?react=1`)
  const start = async () => {
    if (has('reactivation')) return go()
    if (isNativeApp()) return openExternal(webUrl(billingAdd('reactivation')))
    if (b.card && !b.card.onFile) return onAdd ? onAdd('reactivation') : navigate(billingAdd('reactivation'))
    setBusy(true)
    try {
      const r = await addProduct({ product: 'reactivation' })
      const w = addResultWords(r, 'Your own leads')
      setBusy(false)
      if (!w.ok) return note(w.text)
      note('Your own leads added. Free to upload: you pay per appointment or hot lead we deliver')
      go()
    } catch (e) { setBusy(false); note(failWords(e)) }
  }
  return [busy, start]
}

// Add Your own leads (P1114): free to add and to upload, but a card goes on file first.
export function ReactivationDrawer({ open, onClose }) {
  const { b } = useProducts()
  const { addProduct } = useSampleActions()
  const navigate = useNavigate()
  const note = useNote()
  const src = useDataSource()
  const [st, setSt] = useState({ busy: false, err: '' })
  const noCard = b.card && !b.card.onFile
  const add = async () => {
    setSt({ busy: true, err: '' })
    try {
      const r = await addProduct({ product: 'reactivation' })
      const w = addResultWords(r, 'Your own leads')
      if (!w.ok) { setSt({ busy: false, err: w.text }); return }
      setSt({ busy: false, err: '' })
      note(`Your own leads added. Import your first list from Leads.${sampleWords(src)}`)
      onClose()
      navigate(`${paths.leads()}?react=1`)
    } catch (e) { setSt({ busy: false, err: failWords(e) }) }
  }
  return (
    <Drawer open={open} onClose={onClose} title="Upload your own leads" sub={PRODUCTS.reactivation.line}
      footer={<><button type="button" className="tp-primary fx-accent" disabled={noCard || st.busy} onClick={add} data-testid="pr-add-own">{st.busy ? <><Loader2 size={15} className="animate-spin" aria-hidden="true" />Adding…</> : 'Add Your own leads'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <ul className="pr-facts">
        <li>Free to upload. Nothing monthly, no setup fee.</li>
        <li><span className="tp-money">{PRODUCTS.reactivation.price}</span>. We text every lead for you.</li>
        <li>When you start a list we check your card with a <span className="tp-money">$1</span> hold.</li>
      </ul>
      {noCard && <CardStep line="Add a card first. Nothing is charged today." />}
      {st.err && <p className="pr-err" role="alert"><CircleAlert size={15} aria-hidden="true" />{st.err}</p>}
    </Drawer>
  )
}

// P969 — products live inside the Billing plan card (no separate box). The rows show what this agent has (Servicing, Your
// own leads); Change opens ManageDrawer (Remove / Keep, the same confirm words as before); Add opens the drawers above.
// Leads itself is the plan card's hero (Change plan). Nothing here changes a rule: billing, card checks and limits are
// the server's, through the same actions.

// Remove (with its confirm words) or Keep (undo a removal) for one product, in a drawer opened from the plan card.
export function ManageDrawer({ product, open, onClose }) {
  const { b, picked } = useProducts()
  const { removeProduct, keepProduct } = useSampleActions()
  const note = useNote()
  const src = useDataSource()
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState(product)
  if (product && product !== last) setLast(product)
  const key = product || last
  if (!key) return null
  const p = PRODUCTS[key]
  const s = stateOf(b, key)
  const cost = costOf(b, key)
  const words = removeWords(b, key)
  const only = picked.length === 1
  const remove = async () => {
    setBusy(true)
    try {
      const r = await removeProduct(key)
      if (key === 'reactivation') note(`Your own leads removed. Lists already started keep texting.${sampleWords(src)}`)
      else note(`${p.label} ends on ${dayWords(r?.ends)}. You keep it until then.${src === 'sample' ? ' Sample only' : ''}`)
      onClose()
    } catch (e) { note(failWords(e).replace(' Nothing was charged.', '')) }
    setBusy(false)
  }
  const keep = async () => {
    setBusy(true)
    try { await keepProduct(key); note(`You keep ${p.label}. Nothing changes.`); onClose() } catch (e) { note(failWords(e).replace(' Nothing was charged.', '')) }
    setBusy(false)
  }
  return (
    <Drawer open={open} onClose={onClose} title={p.label} sub={p.line}
      footer={<>
        {s.kind === 'ending' && <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={keep} data-keep={key}>Keep {p.label}</button>}
        {s.kind === 'on' && canRemove(b, key) && <button type="button" className="tp-btn ov-ghost tp-danger" disabled={busy} onClick={remove} data-confirm-remove={key}>{words.button}</button>}
        <button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button>
      </>}>
      <ul className="pr-facts">
        <li><span className="tp-money">{cost.big}</span>. {cost.sub}.</li>
        {s.kind === 'ending' && <li>Ends {dayWords(s.on)}. You keep it until then.</li>}
        {s.kind === 'on' && !canRemove(b, key) && <li>{only ? 'It’s your only product. Add another first.' : 'It can’t be removed right now.'}</li>}
      </ul>
      {s.kind === 'on' && canRemove(b, key) && (
        <div className="pr-confirm" role="group" aria-label={words.title}>
          <b>{words.title}</b>
          {words.lines.map(l => <p key={l}>{l}</p>)}
        </div>
      )}
    </Drawer>
  )
}

// The plan card's product lines: only what this agent has (or is about to have). Leads is the card's hero.
export function PlanProductRows({ onManage, onAdd, charged = '' }) {
  const { b } = useProducts()
  const [listBusy, startList] = useStartList(onAdd)
  const sv = stateOf(b, 'servicing')
  const rx = stateOf(b, 'reactivation')
  const ld = stateOf(b, 'leads')
  const cs = costOf(b, 'servicing')
  const cr = costOf(b, 'reactivation')
  return (
    <>
      {ld.kind === 'ending' && (
        <div data-row="leads-ending"><dt>Leads</dt><dd><b>Ends {dayWords(ld.on)}</b><small>You keep it until then</small>
          <button type="button" className="tp-btn ov-ghost bl-undo" onClick={() => onManage('leads')} data-keep="leads">Keep Leads</button></dd></div>
      )}
      {sv.kind !== 'off' && (
        <div data-row="servicing" data-state={sv.kind}><dt>Servicing</dt><dd>
          <b className="tp-money">{sv.kind === 'starting' ? `From ${dayWords(sv.on)}` : cs.big}</b>
          <small>{sv.kind === 'ending' ? `Ends ${dayWords(sv.on)} · ${cs.sub}` : cs.sub}</small>
          <button type="button" className="tp-btn ov-ghost bl-undo" onClick={() => onManage('servicing')} data-manage="servicing">{sv.kind === 'ending' ? 'Keep' : 'Change'}</button></dd></div>
      )}
      {rx.kind !== 'off' && (
        // P1029: the text on the left; Import leads and Remove own leads on the same line, to its right. Remove own leads is
        // the old Change button (opens ManageDrawer: the confirm step, then removes Your own leads).
        <div data-row="own" data-state={rx.kind}><dt>Your own leads</dt><dd className="bl-own">
          <span className="bl-own-text">
            <b className="tp-money">{rx.kind === 'starting' ? `From ${dayWords(rx.on)}` : `${cr.big} or hot lead`}</b>
            <small>Nothing monthly. Free to upload{rx.kind === 'starting' ? '' : charged}</small>
          </span>
          <span className="bl-own-acts">
            <button type="button" className="tp-btn ov-ghost bl-undo" disabled={listBusy} onClick={startList} data-import="own">Import leads</button>
            {rx.kind === 'on' && canRemove(b, 'reactivation') && <button type="button" className="tp-btn ov-ghost bl-undo" onClick={() => onManage('reactivation')} data-manage="reactivation">Remove own leads</button>}
          </span></dd></div>
      )}
    </>
  )
}

// The plan card's quiet adds and the one removal that has no other home: Add servicing, Import leads, Remove Leads.
// P1114b: ownFirst (nothing on) = Upload your own leads is the main button; Billing puts it first.
export function PlanProductActions({ onAdd, onManage, noServicing = false, ownFirst = false }) {
  const { b, picked } = useProducts()
  const [listBusy, startList] = useStartList(onAdd)
  const sv = stateOf(b, 'servicing')
  const rx = stateOf(b, 'reactivation')
  const ld = stateOf(b, 'leads')
  return (
    <>
      {!noServicing && sv.kind === 'off' && ld.kind === 'off' && <button type="button" className="tp-btn ov-ghost" onClick={() => onAdd('servicing')} data-add="servicing"><ShieldCheck size={15} aria-hidden="true" />Add servicing</button>}
      {rx.kind === 'off' && <button type="button" className={ownFirst ? 'tp-primary fx-accent pr-start-main' : 'tp-btn ov-ghost'} disabled={listBusy} onClick={startList} data-import="own"><RotateCcw size={ownFirst ? 16 : 15} aria-hidden="true" />{picked.length ? 'Import leads' : 'Upload your own leads'}</button>}
      {ld.kind === 'on' && picked.length > 1 && canRemove(b, 'leads') && <button type="button" className="pr-quiet" onClick={() => onManage('leads')} data-manage="leads">Remove Leads</button>}
    </>
  )
}

// The drawers Billing opens for products. panel: 'leads' | 'servicing' | 'reactivation' (add) or 'manage-<product>'.
export function ProductDrawers({ panel, close }) {
  const manage = typeof panel === 'string' && panel.startsWith('manage-') ? panel.slice(7) : null
  return (
    <>
      <LeadsDrawer open={panel === 'leads'} onClose={close} />
      <ServicingDrawer open={panel === 'servicing'} onClose={close} />
      <ReactivationDrawer open={panel === 'reactivation'} onClose={close} />
      <ManageDrawer product={manage} open={!!manage} onClose={close} />
    </>
  )
}


// The one small "Add Leads" card (not pushy): Overview for accounts without Leads. compact = the line on Leads.
// P959: Your own leads only: sold leads stay on Leads → Sold. One quiet line, only once something is sold; no Submit, no Clients.
export function AddServicingCard({ leads = [], className = '' }) {
  const { serve } = useProducts()
  if (serve || !leads.some(l => l.stage === 'sold')) return null
  return <p className={`pr-suggest-line ${className}`.trim()} data-suggest="servicing">Want us to keep these on the books? <StartLink product="servicing" className="tp-link">Add Servicing<ArrowRight size={14} aria-hidden="true" /></StartLink></p>
}

// P1116: the upgrade nudge. An uploader who has booked about 20 appointments from their own leads (admin setting) and
// has no Fresh leads sees it in place of the quiet Add Leads card, on Overview and Leads (desktop and phone). Dismiss
// hides it; it comes back at most once a month (hooks/useUpgradeNudge.js).
function UpgradeNudge({ nudge, compact, className }) {
  return (
    <section className={`fx-tile pr-suggest pr-nudge${compact ? ' is-compact' : ''} ${className}`.trim()} aria-label="Fresh leads" data-suggest="nudge">
      <span className="pr-ic is-leads"><PhoneIncoming size={17} aria-hidden="true" /></span>
      <span className="tp-grow"><b>{nudgeLine(nudge.booked)}</b><small>{NUDGE_ASK} <span className="tp-money">{PRODUCTS.leads.price}</span> plus your daily spend.</small></span>
      <StartLink product="leads" className="tp-primary sm fx-accent">Start Leads</StartLink>
      <button type="button" className="fx-ib pr-nudge-x" aria-label="Not now" onClick={nudge.dismiss}><X size={15} aria-hidden="true" /></button>
    </section>
  )
}

export function AddLeadsCard({ compact = false, className = '' }) {
  const { suggest, picked, has } = useProducts()
  const nudge = useUpgradeNudge({ real: useDataSource() === 'real', hasLeads: has('leads') })
  if (nudge.show) return <UpgradeNudge nudge={nudge} compact={compact} className={className} />
  // P1114b: nothing on: no banner on Overview; the lead pages (compact) show the ways to start instead.
  if (picked.length === 0) return compact ? <StartLeadsCard className={className} /> : null
  if (suggest !== 'leads') return null
  if (compact) {
    return <p className={`pr-suggest-line ${className}`.trim()} data-suggest="leads">Want new people too? <StartLink product="leads" className="tp-link">Add Leads<ArrowRight size={14} aria-hidden="true" /></StartLink></p>
  }
  return (
    <section className={`fx-tile pr-suggest ${className}`.trim()} aria-label="Add Leads" data-suggest="leads">
      <span className="pr-ic is-leads"><PhoneIncoming size={17} aria-hidden="true" /></span>
      <span className="tp-grow"><b>Add Leads</b><small>{PRODUCTS.leads.line} <span className="tp-money">{PRODUCTS.leads.price}</span>.</small></span>
      <StartLink product="leads">See Leads</StartLink>
    </section>
  )
}

// P1114b: the ways to start, always in this order. Upload your own leads first and biggest (free to upload, pay per
// booking), then Get fresh leads (Start Leads) and Start Servicing, smaller.
export function StartButtons({ servicing = true }) {
  return (
    <div className="tp-row tp-wrap pr-start" data-start-group>
      <StartLink product="reactivation" className="tp-primary fx-accent pr-start-main"><RotateCcw size={16} aria-hidden="true" />Upload your own leads</StartLink>
      <StartLink product="leads"><PhoneIncoming size={15} aria-hidden="true" />Get fresh leads</StartLink>
      {servicing && <StartLink product="servicing"><ShieldCheck size={15} aria-hidden="true" />Start Servicing</StartLink>}
    </div>
  )
}

// The Leads page's empty state while nothing is on (desktop Leads, phone Leads).
export function StartLeadsCard({ className = '' }) {
  return (
    <section className={`fx-tile pr-nothing ${className}`.trim()} aria-label="Get leads" data-suggest="start">
      <span className="pr-nothing-t"><b>Get leads to work</b><small>Upload your own list for free and pay only when we book one. Or get fresh leads from us.</small></span>
      <StartButtons />
    </section>
  )
}

// P1114: Submit a sale and Clients need Servicing (P1116: on price book v4 Leads no longer includes it). Shown in their
// place until one is paid.
export function ServicingNeeded() {
  return (
    <div className="tp-page fx-page">
      <FirstRun icon={ShieldCheck} title="Start Servicing to submit sales"
        sub={`Servicing keeps the policies you submit on the books: payments, changes and cancellations.${PRICES.leadsIncludeServicing ? ' Leads includes it for the leads you sell.' : ` ${PRODUCTS.servicing.price}.`}`}>
        <div className="tp-row tp-wrap">
          <StartLink product="servicing" className="tp-primary fx-accent">Start Servicing</StartLink>
          <StartLink product="leads">Get fresh leads</StartLink>
        </div>
      </FirstRun>
    </div>
  )
}
