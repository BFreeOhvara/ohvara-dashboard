// P1288 — the "set a new password" link of an account that only looks (functions/look-only-mail). The link works for 7 days: opening the page swaps it for one
// sign-in, so it's still good tomorrow. Pure, so node --test runs it.
export const LINK_KEY = 'k'

const asked = new Map()   // one ask per link: a second one would make the first one's sign-in useless
export function openLink(db, k) {
  if (!asked.has(k)) asked.set(k, ask(db, k))
  return asked.get(k)
}

// ready = signed in, pick a password · gone = too old, or used · again = no answer, and the link is still good
async function ask(db, k) {
  try {
    const { data, error } = await db.functions.invoke('look-only-mail', { body: { action: 'open', k } })
    if (error || !data?.token) {
      const status = error?.context?.status
      return status === 400 ? 'gone' : 'again'
    }
    const { error: no } = await db.auth.verifyOtp({ type: 'recovery', token_hash: data.token })
    return no ? 'again' : 'ready'
  } catch { return 'again' }
}
