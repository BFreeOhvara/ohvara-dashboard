
// P917 — the card on file as a card: brand, last 4 and expiry. Real data may only carry a label ("Visa ending 4242").
export function cardOf(card) {
  if (!card?.onFile) return null
  const m = /^(\w[\w ]*?) ending (\d{4})$/.exec(card.label || '')
  return { brand: card.brand || m?.[1] || 'Card', last4: card.last4 || m?.[2] || null, exp: card.exp || null }
}

// P1181 (Brayden, Dec 14): the card line says what we actually know. A card with its last 4 = "Visa ••4242"; anything
// else (none saved, or an older account whose card we can't read) = "No card yet", with Add card.
const capWord = w => String(w || '').replace(/^\w/, c => c.toUpperCase())
export function cardWords(card) {
  const f = cardOf(card)
  return f && f.last4 ? { known: true, label: `${capWord(f.brand)} ••${f.last4}` } : { known: false, label: 'No card yet' }
}

// P917 — every charge: the nightly lead spend, the monthly plan, the setup fee, with its date, amount and status.
// Tonight's charge comes first (scheduled, or waiting while a declined day is retried). Real data has no list yet:
// its history rows show as paid.
export function chargesOf(b) {
  const n = b.nightNow
  const unpaid = n?.ahead?.find(d => d.status === 'failed')
  const next = n && b.card?.onFile && !b.paused && !b.cancel
    ? [{ id: 'c-next', at: b.nightly?.at || 'Tonight', label: `Lead spend for ${n.forDay}`, kind: 'lead', amount: n.tonight.total, spend: n.tonight.net, fee: n.tonight.fee, tonight: true, status: unpaid ? 'waiting' : 'scheduled' }]
    : []
  const past = b.charges || (b.history || []).map(h => ({ ...h, kind: /plan/i.test(h.label) ? 'plan' : /setup/i.test(h.label) ? 'setup' : 'lead', status: 'paid' }))
  // P952/P957: a reactivation list's (or delivered appointment's) charge reads its own line ("Reactivation · 480 leads · $960", the charge's note).
  return [...next, ...past.map(c => ((c.kind === 'reactivation' || c.kind === 'reactivation_delivery') && !c.label ? { ...c, label: String(c.note || 'Your own leads').replace(/^Reactivation/i, 'Your own leads') } : c))]
}
