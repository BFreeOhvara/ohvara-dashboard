// P1288 — an account that only looks (profiles.ghost). It picks Real or Sample in its menu, the way admins do. Real is a Team Leader's own
// pages, and nothing it taps there saves, sends, calls or messages: the server refuses (migration 414, functions/_shared/ghost.ts), and the
// person sees one sentence, whatever the button would have said. Pure, so node --test runs it; the React side is
// components/agent/OnlyLooks.jsx, and the note itself is kit.jsx's.
export const LOOK_ONLY = 'This is real information, so nothing is saved from here.'
export const onlyLooks = p => !!p && p.ghost === true && p.role === 'agent' && !p.deleted_at
// Its real side opens once a new password was set (ghost_open). Until then it sees the sample, like every test account.
export const looksReal = p => onlyLooks(p) && !!p.ghost_real_at

// Is that account signed in here, with its real side showing?
let on = false
export const setLooking = v => { on = !!v }
export const isLooking = () => on

// "Nothing was saved": what the note listens to.
const subs = new Set(); let said = 0
export function onLookNo(fn) { subs.add(fn); return () => { subs.delete(fn) } }
export const lookNo = () => { if (on) { said = Date.now(); subs.forEach(f => f()) } }
// The button's own words ("Fri blocked", "Not sent"): some come before the server has answered, some right after, and they'd cover the sentence.
// So for this account they wait a moment, and stay away when the server just said no. Everybody else reads them at once.
export const ownWords = show => { if (!on) return show(); const at = Date.now(); setTimeout(() => { if (said < at - 1500) show() }, 900) }

// Something the app does by itself, with nobody having tapped anything: refused like the rest, with no note.
const QUIET = /\/rest\/v1\/(client_error_log|rpc\/(presence_ping|team_news_read|notify_live_room))\b/

// Did the server refuse because the account only looks? The database says it with its hint, a function with its code, a write inside a request
// that only reads with 25006, and file storage only with its own rule's name.
export function saysNo(status, text, { url = '', method = 'GET' } = {}) {
  if (status < 400) return false
  if (/\/storage\/v1\//.test(url)) return method !== 'GET' && /row-level security|only looks|nothing is saved from here/i.test(text)
  let b; try { b = JSON.parse(text) } catch { return false }
  return b?.hint === 'ghost' || b?.code === 'ghost' || b?.code === '25006' || (b?.code === '42501' && b?.message === LOOK_ONLY)
}

// Around the app's calls to the server. Everybody else's answers pass through untouched, unread.
export function lookFetch(base) {
  return async (input, init) => {
    const res = await base(input, init)
    if (!on || res.ok) return res
    const url = String(input?.url || input || ''), text = await res.clone().text().catch(() => '')
    if (!saysNo(res.status, text, { url, method: String(init?.method || input?.method || 'GET').toUpperCase() })) return res
    if (!QUIET.test(url)) lookNo()
    // whatever shows the reason shows the same sentence
    return new Response(JSON.stringify({ code: '42501', hint: 'ghost', details: null, message: LOOK_ONLY, error: LOOK_ONLY }), { status: 403, headers: { 'Content-Type': 'application/json' } })
  }
}

// A link that leaves Ohvara for Phone, Messages, Mail or WhatsApp.
export const leaves = href => /^(tel|sms|smsto|mailto|whatsapp|facetime):/i.test(String(href || '').trim()) || /^https?:\/\/(wa\.me|(api|web|chat)\.whatsapp\.com)\b/i.test(String(href || '').trim())
