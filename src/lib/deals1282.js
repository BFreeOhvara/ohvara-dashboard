// P1282 — Submit a deal: the words, the checks and the deals kept on this device while there's no internet.
// api: hooks/dealsReal1282.js (real) or template/dealsSample1282.js (sample). No React here (deals1282.test.js).
import { apOf } from '../template/saleAp1169.js'

const uuid = () => globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
export const noInternet = e => !!e && (e.offline === true || (!e.code && /fetch|network|load failed|timed? ?out|connection/i.test(`${e.name || ''} ${e.message || e}`)))
export const digits = v => String(v ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
export const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()
export const nameOf = d => clean(`${d?.first || ''} ${d?.last || ''}`) || 'Client'

// A Social Security shape (123-45-6789, however it's spaced). A plain 9-digit policy number is fine.
export const ssnShape = v => /(^|\D)\d{3}\s*[-.\s\u2010-\u2014\u00a0]\s*\d{2}\s*[-.\s\u2010-\u2014\u00a0]\s*\d{4}(\D|$)/.test(String(v ?? ''))
export const SSN_LINE = 'That looks like a Social Security number. It never goes in Ohvara.'

export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
export const EMPTY = { old: null, first: '', last: '', phone: '', ap: '', carrier: '', approved: null, draft: '', product: '', number: '', person: null, isNew: false }
// The form from a lead or client they tapped, from a deal being changed, or from what Athena heard.
export const formOf = (d = {}) => ({ ...EMPTY, first: d.first || '', last: d.last || '', phone: digits(d.phone), ap: d.ap ? String(d.ap) : '', carrier: d.carrier || '', product: d.product || '', number: d.policy_number || '', draft: d.draft || '', approved: d.status ? d.status === 'approved' : d.approved ?? null, person: d.person || null, old: d.old === 'no' ? { yes: false } : d.old && typeof d.old === 'object' ? { ...d.old } : null })
export function splitName(name) { const [first = '', ...rest] = clean(name).split(' '); return { first, last: rest.join(' ') } }

// What's missing or wrong: [box, words], or null. The server checks the same things again.
export function wrong(f, { edit = false } = {}) {
  for (const k of ['first', 'last', 'ap', 'carrier', 'product', 'number']) if (ssnShape(f[k])) return [k, SSN_LINE]
  if (!clean(f.first)) return ['first', 'Add their first name.']
  if (!clean(f.last)) return ['last', 'Add their last name.']
  if (f.phone && digits(f.phone).length !== 10) return ['phone', 'That phone number needs 10 digits. Or leave it empty.']
  const ap = apOf(f.ap)
  if (!ap) return ['ap', 'Add the annual premium (AP), like 1,176.']
  if (ap >= 1000000) return ['ap', 'That AP looks too big. Check it.']
  if (!clean(f.carrier)) return ['carrier', 'Pick the carrier.']
  if (f.approved == null && !edit) return ['approved', 'Is it approved yet?']
  if (f.approved && !f.draft) return ['draft', 'Add the first draft date.']
  return null
}
export const sent = f => ({ first: clean(f.first), last: clean(f.last), phone: digits(f.phone) || null, ap: apOf(f.ap), carrier: clean(f.carrier), product: f.product || null, policy_number: clean(f.number) || null, approved: !!f.approved, draft: f.draft || null,
  lead_id: f.person?.kind === 'lead' ? f.person.id : null, policy_id: f.person?.kind === 'client' ? f.person.id : null, ...(f.old?.yes == null ? {} : { old: f.old.yes ? { yes: true, carrier: clean(f.old.carrier), best: f.old.best || null, at: f.old.at || null, tz: f.old.tz || null, state: f.old.state || null } : { yes: false } }) })
// Everyone they know with exactly this name: asked about before saving, because the same name alone never joins two people.
export function sameName(f, matches = []) {
  const n = clean(`${f.first} ${f.last}`).toLowerCase()
  return f.person || f.isNew || !f.last ? [] : matches.filter(m => clean(m.name).toLowerCase() === n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const dayWords = iso => (/^\d{4}-\d\d-\d\d/.test(iso || '') ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : '')
export const money = v => { const n = Number(v) || 0; return `$${n.toLocaleString('en-US', n % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : undefined)}` }
// What the bot says in WhatsApp (the server's deal_wa_text writes the real one; this is the sample's).
export const waText = (d, agent) => ['🎉 New deal', agent, `${money(d.ap)} AP`, `Drafts ${dayWords(d.draft)}`, d.carrier, 'Submitted in Ohvara'].join('\n')

// P1288: an agent with no team has the form too (my_deals says team: false). There's no leaderboard then, only their own sales.
export const countsWhere = team => (team === false ? 'It’s with your sales' : 'It counts on your team’s leaderboard')
// Where it is, only what's true. d = deal_json; keep = not sent yet, waiting for internet.
export function statusLine(d, team = true) {
  if (d.keep) return d.error ? 'Not sent. Open it and fix it' : 'No internet. It’s kept here and sends by itself'
  const D = d.discord; const W = d.whatsapp
  if (d.status === 'taken_back') return 'Taken back'
  if (d.status === 'waiting') return D === 'waiting' || W === 'waiting' ? 'Saved. It posts once it’s approved' : 'Saved. It counts once it’s approved'
  if (W === 'typed' || D === 'typed') return 'You already posted this one in WhatsApp, so it isn’t posted twice'
  const inD = D === 'posted'; const goingD = D === 'posting'
  if (!inD && !goingD) return `Saved. ${countsWhere(team)}`
  const at = inD ? 'Posted to Discord' : 'Posting to Discord'
  if (W === 'posted') return inD ? 'Posted to Discord and WhatsApp' : 'Posted to WhatsApp. Discord is next'
  if (W === 'posting') return inD ? 'Posted to Discord. WhatsApp is next' : 'Posting to Discord and WhatsApp'
  if (W === 'later') return `${at}. WhatsApp gets it when it’s back`
  if (W === 'unsure') return `${at}. We can’t tell if WhatsApp got it, so have a look there`
  if (W === 'skipped') return `${at}. It didn’t go to WhatsApp`
  return at
}
// Still on its way: worth asking again.
export const moving = d => !!d && !d.keep && d.status === 'approved' && (d.discord === 'posting' || d.whatsapp === 'posting' || d.whatsapp === 'later')

const KEEP = 'ov-deals:'
const NONE = { on: false, ready: false, team: true, name: '', servicing: false, discord: false, whatsapp: false, old_on: false, deals: [], sheets: [] }

export function createDeals({ api, storage = null, user = 'me', retry = 5000, online = () => true }) {
  let st = { ...NONE, kept: [], open: null, list: false }
  const subs = new Set(); const going = {}; let again = null
  const key = KEEP + user
  const put = p => { st = { ...st, ...p }; subs.forEach(f => f()) }
  const save = kept => { put({ kept }); try { if (kept.length) storage?.setItem(key, JSON.stringify(kept)); else storage?.removeItem(key) } catch { /* private window: it still sends online */ } }
  const later = () => { clearTimeout(again); again = setTimeout(() => { flush() }, retry); again?.unref?.() }
  const have = d => { if (d) put({ deals: d.status === 'taken_back' ? st.deals.filter(x => x.id !== d.id) : [d, ...st.deals.filter(x => x.id !== d.id)].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))) }) }

  async function load() {
    if (!st.ready) { try { put({ kept: JSON.parse(storage?.getItem(key) || '[]') }) } catch { /* nothing kept */ } }
    try { const r = await api.list(); put({ ...NONE, ...r, ready: true }); if (r.on && st.kept.length) flush() }
    catch (e) { put({ ready: true, ...(st.kept.length ? { on: true } : {}) }); if (noInternet(e)) { clearTimeout(again); again = setTimeout(load, retry); again?.unref?.() } }
  }
  // One deal to the server. The id was made here, so sending it twice is still one deal.
  function send(k) {
    going[k.id] ||= (async () => {
      try { const d = await api.submit(k.id, k.p); save(st.kept.filter(x => x.id !== k.id)); have(d); return { ok: true, deal: d } }
      catch (e) { return noInternet(e) ? { offline: true } : { ok: false, field: e.hint || null, text: e.message || 'Not saved. Try again.' } }
      finally { delete going[k.id] }
    })()
    return going[k.id]
  }
  async function flush() {
    if (!online()) { if (st.kept.some(k => !k.error)) later(); return }
    for (const k of st.kept.filter(x => !x.error)) {
      const r = await send(k)
      if (r.offline) { later(); return }
      if (!r.ok) save(st.kept.map(x => (x.id === k.id ? { ...x, error: r.text } : x)))
      else api.after?.()
    }
  }
  // Submit. → { ok, deal } | { ok, kept } (no internet: kept here, sends itself) | { ok: false, field, text }
  async function submit(id, p) {
    const k = { id, p, at: new Date().toISOString() }
    save([k, ...st.kept.filter(x => x.id !== id)])
    const r = online() ? await send(k) : { offline: true }
    if (r.offline) { later(); return { ok: true, kept: true, deal: keptDeal(k) } }
    if (!r.ok) save(st.kept.filter(x => x.id !== id))
    return r
  }
  const NET = 'No internet right now. Try again in a moment.'
  const act = async run => { try { const d = await run(); have(d); return { ok: true, deal: d } } catch (e) { return { ok: false, field: e.hint || null, text: noInternet(e) ? NET : e.message || 'That didn’t work. Try again.' } } }

  return {
    get: () => st, sub: f => { subs.add(f); return () => subs.delete(f) }, load, submit, newId: uuid, retryNow: flush,
    // what: { lead } | { fill } (Athena) | { deal } (change it); done: runs once it's saved (the Dialer's result)
    open: (what = {}, done = null) => put({ open: { key: uuid(), ...what, done } }), close: () => put({ open: null }),
    showList: v => put({ list: v }),
    approved: (id, draft) => act(() => api.approved(id, draft)),
    sheetApproved: async (id, draft) => { try { await api.sheetApproved(id, draft); put({ sheets: st.sheets.filter(s => s.id !== id) }); return { ok: true } } catch (e) { return { ok: false, field: e.hint || null, text: noInternet(e) ? NET : e.message } } },
    change: (id, p) => act(() => api.change(id, p)), takeBack: id => act(() => api.takeBack(id)),
    drop: id => save(st.kept.filter(x => x.id !== id)),
    again: async id => { try { const d = await api.get(id); if (d) have(d); return d } catch { return null } },
    forget: () => { clearTimeout(again); try { storage?.removeItem(key) } catch { /* gone */ } put({ ...NONE, kept: [], open: null, list: false }) },
  }
}
// A deal still on this device, in the shape of the others.
export const keptDeal = k => ({ id: k.id, keep: true, error: k.error || null, status: k.p.approved ? 'approved' : 'waiting', created_at: k.at, ...k.p })
export const allDeals = st => [...(st.kept || []).map(keptDeal), ...(st.deals || [])]
export const waitingOf = st => [...(st.deals || []).filter(d => d.status === 'waiting'), ...(st.sheets || [])]
export function forgetAll(storage) { try { Object.keys(storage).filter(k => k.startsWith(KEEP)).forEach(k => storage.removeItem(k)) } catch { /* nothing kept */ } }

// ── The leaderboard card: this week, or this month while nobody has a sale this week. Never a row of zeros. ──
export function boardNow(board, all) {
  const any = p => (all || []).some(a => Number(a[p]?.ap) > 0)
  const period = any('week') ? 'week' : 'month'
  return { period, empty: !any(period), rows: board(all, period), said: period === 'month' && any('month') ? 'Nobody has a sale this week yet, so here’s this month.' : null }
}
// "You're #4 this week, $1,200 to pass Ana R."
export function placeLine({ rows = [], period = 'week' } = {}) {
  const i = rows.findIndex(a => a.you); const when = period === 'week' ? 'this week' : 'this month'
  if (i < 0) return ''
  if (!(rows[i].ap > 0)) return `You’re not on the board ${when} yet. One deal puts you there.`
  if (i === 0) return `You’re #1 ${when}.`
  const gap = Math.round(rows[i - 1].ap - rows[i].ap)
  return gap > 0 ? `You’re #${i + 1} ${when}, ${money(gap)} to pass ${rows[i - 1].name}` : `You’re #${i + 1} ${when}, tied with ${rows[i - 1].name}`
}
export const boardTop = b => (b?.rows || []).filter(a => a.ap > 0).slice(0, 3)
// "Discord and WhatsApp", only the ones this team has.
export const placesOf = s => [s?.discord && 'Discord', s?.whatsapp && 'WhatsApp'].filter(Boolean).join(' and ')
