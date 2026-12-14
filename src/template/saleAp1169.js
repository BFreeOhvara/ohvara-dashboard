// P1169 — the sale's AP, pure (node --test reads it).
// "$1,800.50" / "1800" / "1.8k" -> 1800.5; anything else (empty, 0, negative, over $10M) -> null.
export function apOf(text) {
  const t = String(text ?? '').trim().toLowerCase().replace(/[$,\s]/g, '')
  if (!t) return null
  const m = /^(\d+(?:\.\d+)?)(k)?$/.exec(t)
  if (!m) return null
  const v = Math.round(Number(m[1]) * (m[2] ? 1000 : 1) * 100) / 100
  return v > 0 && v <= 10000000 ? v : null
}
// 1800.5 -> "$1,801" (whole dollars on screen, like the rest of the portal's AP).
export const apWords = v => `$${Math.round(Number(v) || 0).toLocaleString('en-US')}`
export const PRODUCT_CHOICES = ['Term life', 'Whole life', 'Final expense', 'IUL', 'Mortgage protection', 'Annuity', 'Other']
// The form's sale ({ ap: typed text, carrier, product }) from a saved one.
export const blankSale = (s = null) => ({ ap: s?.ap ? String(s.ap) : '', carrier: s?.carrier || '', product: s?.product || '' })
// What the save sends: { ap: number, carrier, product }; null when the AP isn't a real amount.
export const saleOf = s => (apOf(s?.ap) ? { ap: apOf(s.ap), carrier: s.carrier || null, product: s.product || null } : null)
