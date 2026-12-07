// P1127 — what a VA actually knows about a client, and nothing more. Walked through the real flow:
//   lead (Kinward form: name, phone, email, state, age range, mortgage amount) → booked / live transfer →
//   agent marks Sold with Servicing (P1126 form: name, best phone, email optional, city, state, best time, carrier,
//   draft day, monthly premium, policy number only if issued, the old policy if replacing, a note) →
//   or Add a client (an existing policy: name, phone, city, state, carrier, draft day, premium optional, note) →
//   servicing task → VA work (calls, change requests, payment checks) → protected.
// Nothing in that flow asks for a product name, face amount or effective date, so the VA never sees those, and a
// field shows only once someone has entered it (no "Not given" rows). Pure: runs under node --test.
const SUFFIX = { 1: 'st', 2: 'nd', 3: 'rd' }
export const ordinal = n => `${n}${(n % 100 > 10 && n % 100 < 14) ? 'th' : SUFFIX[n % 10] || 'th'}`
export const fmtMoney = v => `$${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const has = v => v !== null && v !== undefined && String(v).trim() !== ''

export const placeOf = c => [c?.city, c?.state].filter(has).join(', ')
export const premiumOf = c => (Number(c?.monthly_premium) > 0 ? `${fmtMoney(c.monthly_premium)} / month` : '')
export const draftOf = c => (Number(c?.draft_day) >= 1 ? `The ${ordinal(Number(c.draft_day))}` : '')

// [label, value] rows, only the ones with a value. `skip` drops rows the caller already shows elsewhere.
export function clientFacts(c, { skip = [] } = {}) {
  const rows = [
    ['Carrier', c?.carrier_name],
    ['Policy number', c?.policy_number],
    ['Premium', premiumOf(c)],
    ['Draft day', draftOf(c)],
    ['Phone', c?.client_phone],
    ['Email', c?.email],
    ['Lives in', placeOf(c)],
    ['Agent', c?.agent],
  ]
  return rows.filter(([k, v]) => has(v) && !skip.includes(k))
}
