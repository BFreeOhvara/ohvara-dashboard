import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { Elements, PaymentElement, useElements, useStripe, EmbeddedCheckoutProvider, EmbeddedCheckout } from '@stripe/react-stripe-js'
import { Loader2, Lock } from 'lucide-react'
import { getStripe, invokeBilling, stripeAppearance } from '../../lib/billing'
import { useTheme } from '../../hooks/useTheme'

// Render into the payment window's left column when it gave one, else right here.
export const there = (slot, node) => (slot ? createPortal(node, slot) : node)

// Prompt 734 — the two places a card is typed, both Stripe's own fields
// inside our page (never our inputs, never through our server). Loaded with
// React.lazy so @stripe/react-stripe-js only ships to someone who opens one.
//
//   CardForm         — Update card: a SetupIntent + Payment Element; the
//                      confirmed card becomes the default via set_default_card.
//   CheckoutEmbed    — Subscribe: Stripe Embedded Checkout for one tier.

function Waiting({ label }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '18px 4px', fontSize: 14, color: 'var(--ov-mute)' }}>
      <Loader2 size={17} className="animate-spin" /> {label}
    </div>
  )
}

// P933: setupAction/saveAction let the admin save their own card for the $1 live check (admin_setup_card / admin_set_card).
export function CardForm({ onSaved, onCancel, setupAction = 'setup_card', saveAction = 'set_default_card' }) {
  const [theme] = useTheme()
  const [setup, setSetup] = useState(null) // { client_secret, publishable_key }
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    invokeBilling(setupAction)
      .then(d => { if (live) setSetup(d) })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [setupAction])

  if (error) return <p role="alert" className="ov-mb-error">{error}</p>
  if (!setup) return <Waiting label="Opening the secure card form…" />
  return (
    <Elements stripe={getStripe(setup.publishable_key)} options={{ clientSecret: setup.client_secret, appearance: stripeAppearance(theme) }}>
      <CardFields onSaved={onSaved} onCancel={onCancel} saveAction={saveAction} />
    </Elements>
  )
}

function CardFields({ onSaved, onCancel, saveAction }) {
  const stripe = useStripe()
  const elements = useElements()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e) {
    e.preventDefault()
    if (!stripe || !elements || busy) return
    setBusy(true)
    setError('')
    try {
      // 3-D Secure, if the bank asks, opens as Stripe's own pop-up; no redirect.
      const { error: err, setupIntent } = await stripe.confirmSetup({ elements, redirect: 'if_required' })
      if (err) throw new Error(err.message || 'That card couldn\'t be saved.')
      const pm = typeof setupIntent.payment_method === 'string' ? setupIntent.payment_method : setupIntent.payment_method?.id
      const d = await invokeBilling(saveAction, { payment_method: pm })
      onSaved(d)
    } catch (e2) {
      setError(e2.message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PaymentElement onReady={() => setReady(true)} options={{ layout: 'tabs', wallets: { applePay: 'auto', googlePay: 'auto', link: 'never' } }} />
      {!ready && <Waiting label="Loading the card form…" />}
      {error && <p role="alert" className="ov-mb-error">{error}</p>}
      <div className="ov-mb-actions">
        <span className="ov-mb-secure"><Lock size={13} strokeWidth={2} aria-hidden="true" /> Your card goes straight to Stripe</span>
        <button type="button" className="ov-ghost ov-mb-btn" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="ov-solid ov-mb-btn" disabled={!ready || busy}>
          {busy ? <><Loader2 size={16} className="animate-spin" /> Saving…</> : 'Save card'}
        </button>
      </div>
    </form>
  )
}

// returnUrl: where Stripe comes back to (default /agent/billing). onSession hears
// about the session (the locked welcome reads the key's mode for its Test mode
// pill). waiting replaces the default "Opening…" line.
export function CheckoutEmbed({ tier, onError, returnUrl, onSession, waiting }) {
  const [session, setSession] = useState(null) // { client_secret, publishable_key }

  useEffect(() => {
    let live = true
    invokeBilling('checkout', { tier, ...(returnUrl ? { return_url: returnUrl } : null) })
      .then(async d => {
        // Stripe.js blocked or offline: say so instead of an empty box.
        await getStripe(d.publishable_key)
        if (!live) return
        onSession?.(d)
        setSession(d)
      })
      .catch(e => { if (live) onError(e) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tier])

  if (!session) return waiting || <Waiting label="Opening secure checkout…" />
  return (
    <div className="ov-mb-embed">
      <EmbeddedCheckoutProvider stripe={getStripe(session.publishable_key)} options={{ clientSecret: session.client_secret }}>
        <EmbeddedCheckout />
      </EmbeddedCheckoutProvider>
    </div>
  )
}

// P1160 — the portal's payment window: Stripe's Payment Element for one PaymentIntent (lead-spend pay_open), in our own
// window. Card, Apple Pay and Google Pay (wallets show where the device offers them). 3-D Secure, if the bank asks, is
// Stripe's in-page pop-up; redirect only 'if_required', which card payments never are. onConfirmed hears Stripe's
// answer; the server then checks it (pay_check) before anything turns on.
// P1011 (Brayden, Dec 19): no Stripe Link "save my information" box (it doubled the height), and slot = the window's
// left column: the Pay button renders there (still this form's submit button) so it is always in view.
export function PayForm({ clientSecret, publishableKey, payLabel, onConfirmed, slot = null }) {
  const [theme] = useTheme()
  return (
    <Elements stripe={getStripe(publishableKey)} options={{ clientSecret, appearance: stripeAppearance(theme) }}>
      <PayFields payLabel={payLabel} onConfirmed={onConfirmed} slot={slot} />
    </Elements>
  )
}

function PayFields({ payLabel, onConfirmed, slot }) {
  const formId = useId()
  const stripe = useStripe()
  const elements = useElements()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function pay(e) {
    e.preventDefault()
    if (!stripe || !elements || busy) return
    setBusy(true)
    setError('')
    const { error: err, paymentIntent } = await stripe.confirmPayment({ elements, redirect: 'if_required', confirmParams: { return_url: window.location.href } })
    if (err) { setError(err.message || 'The payment didn\'t go through. Try another card.'); setBusy(false); return }
    try { await onConfirmed(paymentIntent) } catch (e2) { setError(e2.message || 'The payment didn\'t go through.') }
    setBusy(false)
  }
  return (
    <form id={formId} onSubmit={pay} className="pw-form" data-testid="pay-form">
      <PaymentElement onReady={() => setReady(true)} options={{ layout: 'tabs', wallets: { applePay: 'auto', googlePay: 'auto', link: 'never' } }} />
      {!ready && <Waiting label="Loading the secure payment form…" />}
      {error && <p role="alert" className="pw-err" data-testid="pay-error">{error}</p>}
      {there(slot, <>
        <button type="submit" form={formId} className="tp-primary fx-accent pw-pay" disabled={!ready || busy} data-testid="pay-submit">
          {busy ? <><Loader2 size={16} className="animate-spin" /> Paying…</> : payLabel}
        </button>
        <span className="pw-secure"><Lock size={13} strokeWidth={2} aria-hidden="true" /> Your card goes straight to Stripe. We never see the number.</span>
      </>)}
    </form>
  )
}
