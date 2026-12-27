// P1278 (Brayden, Dec 26) — "Are you licensed?" on Create account and every agent invite: asked once, confirmed once. What the answer opens is decided on
// the server (claim-invite, self-signup, migration 403); this file is the words, the answer kept through Google / Apple, and the calls.
// Pure: the supabase client is handed in, so node --test can fake it.

export const QUESTION = 'Are you licensed to sell life insurance?'
export const CHOICES = [
  { yes: true, title: 'Yes, I’m licensed', sub: 'You have your state license and an NPN.' },
  { yes: false, title: 'Not yet', sub: 'We’ll help you get it.' },
]
export const PICK_ONE = 'Tell us if you’re licensed.'
// Repeats their own answer. Tapping the choice never counts as this.
export const sure = yes => (yes ? { title: 'You’re licensed, right?', go: 'Yes, I’m licensed' } : { title: 'You’re not licensed yet, right?', go: 'Right, not yet' })

// A confirmed answer, kept in this browser while they're at Google or Apple, next to the invite (lib/oauth.js) and just as long: one hour.
const KEY = 'ohvara-licensed'
const HOUR = 60 * 60e3
export function holdLicensed(yes) { try { localStorage.setItem(KEY, JSON.stringify({ yes: yes === true, at: Date.now() })) } catch { /* blocked: they're asked again */ } }
export function heldLicensed() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return typeof v?.yes === 'boolean' && Date.now() - v.at < HOUR ? v.yes : null } catch { return null }
}
export function forgetLicensed() { try { localStorage.removeItem(KEY) } catch { /* blocked */ } }

const WAIT = 'That didn’t go through. Check your signal and try again.'
const fail = (message, code) => Object.assign(new Error(message || WAIT), { code: code || null })
export async function call(db, fn, body) {
  const { data, error } = await db.functions.invoke(fn, { body })
  if (!error) return data
  let d = null
  try { d = await error.context?.json() } catch { /* not JSON */ }
  throw fail(d?.error, d?.code)
}
export const licensedApi = db => ({
  // On an invite or a team link, with the account they're signed in to. Without an answer it only says what's missing.
  take: (token, body = {}) => call(db, 'claim-invite', { action: 'claim_oauth', token, ...body }),
  answer: body => call(db, 'claim-invite', { action: 'answer', ...body }),
  // The call: ours makes the application and answers its private link; the calendar (recruit-call) is the one on saintimperialgroup.com.
  book: (state, last) => call(db, 'claim-invite', { action: 'book', state, last }).then(r => r.book),
  times: t => call(db, 'recruit-call', { action: 'view', t }),
  pick: (t, at, tz) => call(db, 'recruit-call', { action: 'book', t, at, tz }),
  resend: () => call(db, 'account-email', { action: 'resend' }),
  // They're an agent now: a sign-in that says so, then their portal from the start.
  open: async () => { await db.auth.refreshSession().catch(() => {}); window.location.replace('/') },
  // "Not licensed yet?" in an agent's Settings. Becoming a recruit ends every sign-in, so it answers a one-time code for this browser.
  can: async () => { const { data, error } = await db.rpc('my_licensed'); return !error && data?.can === true },
  async notYet() {
    const r = await call(db, 'recruit-path', { action: 'not_licensed', confirm: true })
    const { error } = await db.auth.verifyOtp({ token_hash: r.code, type: 'email' })
    if (error) throw fail('It’s done. Sign in again to open your page.', 'signin')
    return r
  },
})

// The leader's list and the person's page: what they told us when they joined, for as long as it says something the list doesn't know better.
// r = a row of the list. A license number settles it; so does selling. Marked by a leader isn't something they said.
export function saidWord(r) {
  if (typeof r?.licensed?.said !== 'boolean' || r.npn || r.step === 'selling') return null
  return !r.licensed.said ? 'Not licensed yet' : r.licensed.how === 'leader' ? 'Already licensed' : 'Said they’re licensed'
}

// "I already have a leader": what they paste → where it opens. The whole link, or just its end. null = not an invite.
export function inviteIn(text) {
  const s = String(text || '').trim()
  const path = /\/path\/?#([0-9a-f]{64})(?![0-9a-f])/i.exec(s)
  if (path) return `/path#${path[1].toLowerCase()}`
  const t = /\/join\/?\?(?:[^\s#]*&)?t=([\w-]{6,80})/.exec(s) || /\/j\/([\w-]{6,80})/.exec(s)
  if (t) return `/join?t=${t[1]}`
  const code = /\/join\/([\w-]{3,80})/.exec(s)
  return code ? `/join/${code[1]}` : null
}
