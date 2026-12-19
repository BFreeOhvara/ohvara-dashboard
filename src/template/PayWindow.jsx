// P1160 (Brayden, Dec 12): every purchase is paid right here in the portal, never on another page or tab, and there is
// never a separate "Add a card" step. lib/payHere.js opens this window; the shells (TemplateFrame, MobileFrame) host it.
//
//   pay      Stripe's Payment Element for the purchase's own charge (lead-spend pay_open). Pay → Stripe confirms it in
//            the page (3-D Secure as Stripe's pop-up) → lead-spend pay_check asks Stripe → "You're all set" → closes and
//            the page refreshes. A decline shows Stripe's words and nothing turns on. Closing it cancels the payment.
//   card     The same window with a card form (SetupIntent), for a purchase that is charged later (a Team Leader paying
//            for his agents): the card is saved, then the purchase runs.
//   methods  Billing › Payment method › Change: the saved cards, which one renewals use, add one, remove one.
// Sample data: the same window with a sample card (?pay=declined shows a declined card). Nothing is charged.
import { lazy, Suspense, useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { BadgeCheck, Check, CreditCard, Loader2, Lock, Plus, Trash2 } from 'lucide-react'
import { Drawer, Chip, useNote } from './kit'
import { useDataSource, useSampleActions } from './data'
import { usePayWindow, settle, invokeLeadSpend, usd2, closedError } from '../lib/payHere'
import { invokeBilling } from '../lib/billing'
import './payWindow1160.css'

const PayForm = lazy(() => import('../components/agent/StripeForms').then(m => ({ default: m.PayForm })))
const CardForm = lazy(() => import('../components/agent/StripeForms').then(m => ({ default: m.CardForm })))
const Opening = ({ label = 'Opening the secure payment form…' }) => <p className="pw-wait" role="status"><Loader2 size={16} className="animate-spin" aria-hidden="true" />{label}</p>
const wait = ms => new Promise(r => setTimeout(r, ms))

export function PayHost() {
  const s = usePayWindow()
  const sample = useDataSource() !== 'real'
  if (!s) return null
  if (s.kind === 'methods') return <MethodsWindow key={s.id} s={s} sample={sample} />
  return <PayWindow key={s.id} s={s} sample={sample} />
}

// What they're paying for: the amount today, what it is, then what happens next. P1011: one line per point — the
// charge's words ("Dialer + Text campaign, Dec 19 to Dec 26 · 25 hours + 2,000 texts") without the title the window
// already shows, then "Then $149 every Saturday.", then s.line ("Cancel any time.").
export const pointsOf = (words, title) => String(words || '').split(' · ').map((w, i) => (i === 0 && title && w.startsWith(`${title}, `) ? w.slice(title.length + 2) : w).trim()).filter(Boolean)
function Summary({ s, amount, words }) {
  const pts = pointsOf(words ?? s.words, s.title)
  return (
    <div className="pw-sum" data-testid="pay-summary">
      {amount != null && <p className="pw-big"><b className="tp-money">{usd2(amount)}</b><small>today</small></p>}
      <ul className="pw-pts">
        {pts.map(w => <li key={w}><Check size={15} aria-hidden="true" />{w}</li>)}
        {s.then && <li className="is-then" data-testid="pay-then"><Check size={15} aria-hidden="true" />{s.then}</li>}
        {s.line && <li><Check size={15} aria-hidden="true" />{s.line}</li>}
      </ul>
    </div>
  )
}

function Done({ status, card }) {
  return (
    <div className="pw-done" role="status" data-testid="pay-done">
      <span className="pw-done-ic"><BadgeCheck size={30} aria-hidden="true" /></span>
      <b>{status === 'processing' ? 'Your bank is processing it' : 'You’re all set'}</b>
      <small>{status === 'processing' ? 'It turns on as soon as it clears. We’ll let you know.' : card ? `Paid with your ${card}. It’s saved for renewals; change it any time in Billing.` : 'It’s on now.'}</small>
    </div>
  )
}

function PayWindow({ s, sample }) {
  const { cardSaved } = useSampleActions()
  const { search } = useLocation()
  const isCard = s.kind === 'card'
  // loading | form | checking | done | fatal. Sample data and the card form (it makes its own SetupIntent) start on the form.
  const [st, setSt] = useState(() => (sample || isCard ? { phase: 'form', amount: sample ? s.amount_cents ?? null : null } : { phase: 'loading' }))
  const [open, setOpen] = useState(true)
  const [slot, setSlot] = useState(null) // P1011: the left column's Pay spot, under the summary
  const doneRef = useRef(null)

  useEffect(() => {
    let live = true
    if (sample || isCard) return undefined
    invokeLeadSpend('pay_open', { charge_id: s.charge_id })
      .then(d => {
        if (!live) return
        if (d?.status === 'paid') { setSt({ phase: 'done', status: 'paid', card: d.card }); return }
        setSt({ phase: 'form', secret: d.client_secret, pk: d.publishable_key, amount: d.amount_cents, words: d.words })
      })
      .catch(e => live && setSt({ phase: 'fatal', error: e.message || 'The payment form didn’t open. Nothing was charged.' }))
    return () => { live = false }
  }, [s.charge_id, sample, isCard])

  // Done: a moment to read "You're all set", then close and refresh what the page shows.
  useEffect(() => {
    if (st.phase !== 'done') return undefined
    doneRef.current = { status: st.status, card: st.card }
    const t = setTimeout(() => { setOpen(false); Promise.resolve(cardSaved?.()).catch(() => null); settle(s.id, true, doneRef.current) }, 1600)
    return () => clearTimeout(t)
  }, [st.phase, st.status, st.card, s.id, cardSaved])

  // After Stripe confirms in the page: the server asks Stripe itself before anything turns on.
  const confirmed = useCallback(async () => {
    setSt(x => ({ ...x, phase: 'checking' }))
    for (let i = 0; i < 8; i++) {
      const r = await invokeLeadSpend('pay_check', { charge_id: s.charge_id })
      if (r?.status === 'paid' || r?.status === 'processing') { setSt({ phase: 'done', status: r.status, card: r.card }); return }
      if (r?.failure) { setSt(x => ({ ...x, phase: 'form' })); throw new Error(r.failure) }
      await wait(1500)
    }
    setSt({ phase: 'done', status: 'processing' })
  }, [s.charge_id])

  const close = useCallback(async () => {
    if (st.phase === 'done') { setOpen(false); settle(s.id, true, doneRef.current || { status: st.status }); return }
    setOpen(false)
    if (!sample && !isCard && s.charge_id) {
      // Stripe is asked first: a payment that went through is kept, never thrown away.
      try { const r = await invokeLeadSpend('pay_cancel', { charge_id: s.charge_id }); if (r?.status === 'paid') { settle(s.id, true, { status: 'paid', card: r.card }); return } } catch { /* the 24-hour sweep cancels it */ }
    }
    settle(s.id, false, closedError())
  }, [st.phase, st.status, sample, isCard, s.charge_id, s.id])

  const amount = st.amount ?? s.amount_cents ?? null
  const payLabel = isCard ? 'Save card and turn it on' : amount != null ? `Pay ${usd2(amount)}` : 'Pay'
  return (
    <Drawer open={open} center onClose={close} title={s.title || 'Pay'} sub={isCard ? 'Your card is saved for these charges' : 'Pay right here. Your card is saved only for what renews.'}>
      <div className="pw pw-two" data-testid="pay-window" data-kind={s.kind} data-phase={st.phase}>
        {st.phase === 'done' ? <Done status={st.status} card={st.card} /> : <>
          <div className="pw-l"><Summary s={s} amount={isCard ? null : amount} words={st.words} /></div>
          {!isCard && <div className="pw-go" ref={setSlot} />}
          <div className="pw-r">
          {st.phase === 'loading' && <Opening />}
          {st.phase === 'fatal' && <p className="pw-err" role="alert">{st.error}</p>}
          {st.phase === 'checking' && <Opening label="Confirming with your bank…" />}
          {st.phase === 'form' && (sample
            ? <SampleFields payLabel={payLabel} slot={slot} declined={/[?&]pay=declined/.test(search)} onPaid={() => setSt({ phase: 'done', status: 'paid', card: 'Visa ending 4242' })} />
            : isCard
              ? <Suspense fallback={<Opening />}><CardForm onCancel={close} onSaved={d => setSt({ phase: 'done', status: 'paid', card: d?.card?.label || null })} /></Suspense>
              : <Suspense fallback={<Opening />}><PayForm clientSecret={st.secret} publishableKey={st.pk} payLabel={payLabel} onConfirmed={confirmed} slot={slot} /></Suspense>)}
          </div>
        </>}
      </div>
    </Drawer>
  )
}

// Sample data: the window's look with a sample card. Nothing is charged; ?pay=declined shows Stripe's decline words.
function SampleFields({ payLabel, declined, onPaid, slot = null }) {
  const formId = useId()
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const pay = async e => {
    e.preventDefault()
    setBusy(true); setErr('')
    await wait(500)
    setBusy(false)
    if (declined) { setErr('Your card was declined. Try another card.'); return }
    onPaid()
  }
  return (
    <form id={formId} className="pw-form" onSubmit={pay} data-testid="pay-form">
      <div className="pw-sample" aria-label="Sample card (nothing is charged)">
        <span className="pw-tabs"><b><CreditCard size={15} aria-hidden="true" />Card</b><i>Wallet</i></span>
        <label>Card number<input readOnly value="4242 4242 4242 4242" /></label>
        <span className="pw-row"><label>Expiry<input readOnly value="08 / 28" /></label><label>CVC<input readOnly value="123" /></label><label>ZIP<input readOnly value="75201" /></label></span>
      </div>
      {err && <p role="alert" className="pw-err" data-testid="pay-error">{err}</p>}
      {(c => (slot ? createPortal(c, slot) : c))(<>
        <button type="submit" form={formId} className="tp-primary fx-accent pw-pay" disabled={busy} data-testid="pay-submit">{busy ? <><Loader2 size={16} className="animate-spin" /> Paying…</> : payLabel}</button>
        <span className="pw-secure"><Lock size={13} strokeWidth={2} aria-hidden="true" /> Sample only. Nothing is charged.</span>
      </>)}
    </form>
  )
}

// ── Payment method › Change ──────────────────────────────────────────────────────────────────────────────────────
const SAMPLE_METHODS = [
  { id: 'pm_s1', label: 'Visa ending 4242', exp_month: 8, exp_year: 2028, default: true },
  { id: 'pm_s2', label: 'Mastercard ending 4444', exp_month: 3, exp_year: 2027, default: false },
]
function MethodsWindow({ s, sample }) {
  const note = useNote()
  const { cardSaved } = useSampleActions()
  const [open, setOpen] = useState(true)
  const [list, setList] = useState(sample ? SAMPLE_METHODS : null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [adding, setAdding] = useState(false)
  const load = useCallback(async () => {
    try { setList((await invokeBilling('methods')).methods || []) } catch (e) { setErr(e.message); setList([]) }
  }, [])
  useEffect(() => { if (!sample) Promise.resolve().then(load) }, [load, sample])
  const close = () => { setOpen(false); Promise.resolve(cardSaved?.()).catch(() => null); settle(s.id, true, null) }
  const act = async (id, what) => {
    setBusy(id + what); setErr('')
    try {
      if (sample) {
        setList(l => (what === 'remove' ? (l.length === 1 ? (setErr('This is your only card and something still renews on it. Add another card first.'), l) : l.filter(m => m.id !== id).map((m, i) => ({ ...m, default: m.default || (l.find(x => x.id === id)?.default && i === 0) })))
          : l.map(m => ({ ...m, default: m.id === id }))))
      } else if (what === 'remove') {
        setList((await invokeBilling('method_remove', { payment_method: id })).methods || [])
      } else {
        await invokeBilling('set_default_card', { payment_method: id }); await load()
      }
      if (!sample || what !== 'remove' || list.length > 1) note(what === 'remove' ? 'Card removed' : 'Renewals now use this card')
    } catch (e) { setErr(e.message) } finally { setBusy('') }
  }
  return (
    <Drawer open={open} center onClose={close} title="Payment method" sub="Renewals, extra hours and texts, and lead spend use your default card">
      <div className="pw" data-testid="methods-window">
        {!list ? <Opening label="Loading your cards…" /> : (
          <ul className="pw-methods">
            {list.map(m => (
              <li key={m.id} data-method={m.id} className={m.default ? 'is-default' : ''}>
                <CreditCard size={18} aria-hidden="true" />
                <span className="tp-grow"><b>{m.label}</b>{m.exp_month && <small className="tp-num">Expires {String(m.exp_month).padStart(2, '0')}/{String(m.exp_year).slice(-2)}</small>}</span>
                {m.default ? <Chip tone="green">Default</Chip>
                  : <button type="button" className="tp-btn ov-ghost sm" disabled={!!busy} onClick={() => act(m.id, 'default')}>Make default</button>}
                <button type="button" className="tp-btn ov-ghost sm pw-rm" aria-label={`Remove ${m.label}`} disabled={!!busy} onClick={() => act(m.id, 'remove')}><Trash2 size={14} aria-hidden="true" /></button>
              </li>
            ))}
            {!list.length && <li className="pw-none"><span className="tp-grow">No card saved yet. Your card is saved when you pay for something that renews.</span></li>}
          </ul>
        )}
        {err && <p className="pw-err" role="alert">{err}</p>}
        {adding
          ? (sample
            ? <SampleFields payLabel="Save card" onPaid={() => { setList(l => [...l.map(m => ({ ...m, default: false })), { id: `pm_s${l.length + 1}`, label: 'Amex ending 0005', exp_month: 1, exp_year: 2030, default: true }]); setAdding(false); note('Card saved. Renewals use it now') }} />
            : <Suspense fallback={<Opening />}><CardForm onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); load(); note('Card saved. Renewals use it now') }} /></Suspense>)
          : <button type="button" className="tp-btn ov-ghost" onClick={() => setAdding(true)} data-testid="methods-add"><Plus size={15} aria-hidden="true" />Add a card or wallet</button>}
      </div>
    </Drawer>
  )
}
