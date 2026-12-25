// P1241 — the call sheets on this device: every keystroke is kept here first, then sent. With no internet the unsent part
// waits in this browser (only until it's saved, only for this person, gone at sign-out) and goes out by itself.
// api: callSheetReal1241.js (real) or callSheetSample1241.js (sample). No screen code here (callSheetStore1241.test.js).
import { fieldOf, fromLead, isBlank, oldNumberWhy, onlyBlanks, privateNumber } from './callSheet1241.js'

const uuid = () => globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
export const noInternet = e => !!e && (e.offline === true || (!e.code && /fetch|network|load failed|timed? ?out|connection/i.test(`${e.name || ''} ${e.message || e}`)))
const mergePatch = (a, b) => ({ ...a, ...b, info: { ...a?.info, ...b?.info }, health: { ...a?.health, ...b?.health } })
const KEEP = 'ov-call-sheets:'
const PICKED = ['date', 'tobacco', 'for', 'yesno', 'plan']
const omit = (o, k) => Object.fromEntries(Object.entries(o || {}).filter(([x]) => x !== k))

export function createSheets({ api, storage = null, user = 'me', wait = 600, retry = 5000, now = () => new Date(), online = () => true }) {
  let st = { on: false, ready: false, servicing: false, sheets: {}, open: null, view: null, save: 'saved', error: null, refused: {}, known: {}, loading: {} }
  const subs = new Set(); let pend = {}; const busy = {}; const timers = {}; const moved = {}; const last = {}; let again = null
  const key = KEEP + user
  const put = p => { st = { ...st, ...p }; subs.forEach(f => f()) }
  const real = id => moved[id] || id
  const keep = () => { try { if (Object.keys(pend).length) storage?.setItem(key, JSON.stringify(pend)); else storage?.removeItem(key) } catch { /* private window: it still saves online */ } }
  const setSheet = (id, p) => put({ sheets: { ...st.sheets, [id]: { ...st.sheets[id], ...p, id } } })
  const state = () => put({ save: !Object.keys(pend).length ? 'saved' : st.save === 'offline' ? 'offline' : 'saving' })

  // A sheet from the server, under whatever is still unsent here.
  const take = s => {
    const p = pend[s.id] || {}; const old = st.sheets[s.id]
    return { ...old, ...s, info: clean({ ...s.info, ...p.info }), health: clean({ ...(s.health || old?.health), ...p.health }), full: !!s.health || !!old?.full }
  }
  const clean = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== '' && v != null))

  async function load() {
    try {
      const r = await api.list()
      const sheets = { ...st.sheets }
      for (const s of r.sheets || []) sheets[s.id] = take(s)
      put({ on: !!r.on, servicing: !!r.servicing, ready: true, sheets })
      if (!r.on) return
      let left = {}; try { left = JSON.parse(storage?.getItem(key) || '{}') } catch { /* nothing kept */ }
      for (const [id, p] of Object.entries(left)) if (!pend[id]) { pend[id] = p; setSheet(id, { status: p.end ? 'not_sold' : 'open', ...(p.end ? { waiting: true, next_at: p.end.back || null } : {}), calls: [], ...st.sheets[id], info: clean({ ...st.sheets[id]?.info, ...p.info }), health: clean({ ...st.sheets[id]?.health, ...p.health }), lead_id: st.sheets[id]?.lead_id || p.lead_id || null }); put({ save: 'saving' }); flush(id) }
    } catch (e) { put({ ready: true }); if (noInternet(e)) later() }
  }
  const later = () => { clearTimeout(again); again = setTimeout(() => { Object.keys(pend).forEach(flush); if (!st.on) load() }, retry); again?.unref?.() }

  // Send what changed. Answers typed while it was on its way go in the next one.
  async function flush(id0) {
    const id = real(id0); clearTimeout(timers[id])
    if (!pend[id]) return true
    if (busy[id]) { await busy[id]; return flush(id) }
    if (!online()) { put({ save: 'offline' }); later(); return false }
    const sent = pend[id]
    busy[id] = (async () => {
      try {
        const r = await api.save(id, sent)
        const p = pend[id]; const left = {}
        for (const g of ['info', 'health']) for (const [k, v] of Object.entries(p[g] || {})) if (sent[g]?.[k] !== v) (left[g] ||= {})[k] = v
        delete pend[id]
        if (p.end && p.end !== sent.end) left.end = p.end
        let to = id
        if (r.id !== id) {                                                     // this lead already had a sheet: carry on in that one
          to = r.id; moved[id] = to
          const { [id]: was, ...rest } = st.sheets
          put({ sheets: { ...rest, [to]: { ...was, ...rest[to], full: false } }, open: st.open === id ? to : st.open, refused: { ...st.refused, [to]: st.refused[id] } })
        }
        if (sent.end) last[id] = { joined: r.joined, said: r.said }
        if (Object.keys(left).length) pend[to] = mergePatch(pend[to] || {}, left)
        put({ sheets: { ...st.sheets, [to]: { ...take(r), local: false, waiting: false, full: to === id ? true : !!st.sheets[to]?.full } }, known: { ...st.known, [to]: r.known || null }, error: null,
          refused: Object.keys(r.refused || {}).length ? { ...st.refused, [to]: { ...st.refused[to], ...r.refused } } : st.refused })
        if (to !== id) getFull(to)
        keep(); st.save === 'offline' && put({ save: 'saving' }); state()
        if (pend[to]) timers[to] = setTimeout(() => flush(to), wait)
        return true
      } catch (e) {
        if (noInternet(e)) { put({ save: 'offline' }); later(); return false }
        put({ save: 'error', error: e.message || 'Not saved' }); return false
      } finally { delete busy[id] }
    })()
    return busy[id]
  }

  async function getFull(id) {
    try { const s = await api.get({ id }); if (s) { setSheet(id, { ...take(s), full: true }); put({ known: { ...st.known, [id]: s.known || null } }) } } catch { /* the list's copy stays */ }
  }

  function change(id0, p) {
    const id = real(id0); const s = st.sheets[id]; if (!s) return
    const start = s.start || null
    pend[id] = mergePatch(mergePatch(pend[id] || {}, start || {}), p)
    setSheet(id, { info: clean({ ...s.info, ...p.info }), health: clean({ ...s.health, ...p.health }), ...(p.lead_id ? { lead_id: p.lead_id } : {}), start: null, updated_at: now().toISOString() })
    keep(); if (st.save !== 'offline') put({ save: 'saving' })
    clearTimeout(timers[id]); timers[id] = setTimeout(() => flush(id), wait)
  }

  // One answer. A number that never belongs here is refused before it's kept or sent.
  function edit(id0, k, value) {
    const id = real(id0); const f = fieldOf(k); if (!f || !st.sheets[id]) return null
    const v = String(value ?? '').slice(0, f.kind === 'long' ? 2000 : 200)
    const why = k === 'old_number' ? oldNumberWhy(v) : ['phone', 'email', 'state', 'zip', 'draft_day', 'lead_type', 'source'].includes(k) || PICKED.includes(f.kind) ? null : privateNumber(v)
    const rest = omit(st.refused[id], k)
    put({ refused: { ...st.refused, [id]: why ? { ...rest, [k]: why } : rest } })
    if (why) return why
    change(id, { [f.g]: { [k]: v } })
    return null
  }

  // Open the sheet for a lead (or a blank one). Nothing is sent until they type, unless a call is on right now.
  function open({ lead = null, came = 'new', onCall = false, withSheet = null, id: want = null } = {}) {
    if (want) { const id = real(want); put({ open: id, view: 'sheet' }); if (!st.sheets[id]?.full) getFull(id); return id }
    const at = now().toISOString(); const lid = lead?.id && /^[0-9a-f]{8}-/.test(lead.id) ? lead.id : lead?.id && api.sample ? lead.id : null
    const have = lid && !withSheet ? Object.values(st.sheets).filter(s => s.lead_id === lid && !s.with_sheet && s.status !== 'wrong').sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0] : null
    const known = fromLead(lead)
    if (have) {
      setSheet(have.id, { start: { call: at, info: onlyBlanks(have.info, known) }, info: { ...have.info, ...onlyBlanks(have.info, known) } })
      put({ open: have.id, view: 'sheet' }); if (!have.full) getFull(have.id)
      if (onCall) change(have.id, {})
      return have.id
    }
    const id = uuid(); const start = { came, call: at, ...(lid ? { lead_id: lid } : {}), ...(withSheet ? { with_sheet: withSheet } : {}), info: known }
    put({ sheets: { ...st.sheets, [id]: { id, status: 'open', came, lead_id: lid, with_sheet: withSheet, info: known, health: {}, calls: [at], start, full: true, created_at: at, updated_at: at, local: true } }, open: id, view: 'sheet' })
    if (onCall) change(id, {})
    if (lid && !withSheet) handed(id, lid)
    return id
  }
  // The lead was handed over by a teammate who already filled in a sheet: start from their answers.
  async function handed(id, lead) {
    try {
      const s = await api.get({ lead }); if (!s) return
      if (s.mine === false) { const cur = st.sheets[real(id)]; if (cur) { change(id, { info: onlyBlanks(cur.info, s.info), health: onlyBlanks(cur.health, s.health) }); setSheet(real(id), { from: s.by || 'your teammate' }) } }
      else if (s.id !== id && !pend[id]) { const rest = omit(st.sheets, id); moved[id] = s.id; put({ sheets: { ...rest, [s.id]: { ...take(s), full: true } }, open: st.open === id ? s.id : st.open }) }
    } catch { /* their own blank sheet is fine */ }
  }

  // The quick log: who, why and how it ended, in one trip. With no internet it waits here and sends itself, like the rest.
  // → { ok, offline?, id, joined?, said? }. The server puts the same caller in the record they already have.
  async function quick({ info, reason, back = null }) {
    const at = now().toISOString(); const id = uuid()
    const patch = { came: 'new', call: at, info: clean(info), end: { reason, ...(back ? { back } : {}), k: id } }
    pend[id] = patch; keep()
    put({ save: 'saving', sheets: { ...st.sheets, [id]: { id, status: 'not_sold', came: 'new', lead_id: null, with_sheet: null, info: patch.info, health: {}, calls: [at], reason: null, next_at: back, created_at: at, updated_at: at, done_at: at, local: true, waiting: true } } })
    const ok = await flush(id); const to = real(id)
    if (ok) return { ok: true, id: to, joined: !!last[id]?.joined, said: last[id]?.said || null, status: st.sheets[to]?.status }
    if (st.save === 'offline') return { ok: true, offline: true, id }
    const text = st.error || 'Not saved. Try again.'; delete pend[id]; keep(); put({ sheets: omit(st.sheets, id), error: null }); state()
    return { ok: false, text }
  }
  // Two sheets for one person: what was typed on the new one goes in the blanks of the old one, and the new one is erased.
  async function join(from0, to) {
    const from = real(from0); const a = st.sheets[from]; if (!a || !st.sheets[to] || from === to) return
    await getFull(to); const b = st.sheets[to]; if (!b.full) return
    change(to, { call: a.calls?.at(-1) || a.start?.call || now().toISOString(), info: onlyBlanks(b.info, a.info), health: onlyBlanks(b.health, a.health) })
    put({ open: to, view: 'sheet' })
    if (!(await flush(to))) return                                             // no internet: both stay until it's back, nothing is lost
    clearTimeout(timers[from]); delete pend[from]; keep(); if (busy[from]) await busy[from].catch(() => {})
    try { await api.wrong(real(from)); drop(from) } catch { /* the extra one stays in the list */ }
  }

  function close() {
    const id = st.open; const s = id && st.sheets[id]
    if (s?.local && !pend[id] && !busy[id] && s.start && isBlank({ ...s, info: Object.fromEntries(Object.entries(s.info).filter(([k]) => !(k in (s.start.info || {})))) })) put({ sheets: omit(st.sheets, id) })   // opened and closed: nothing to keep
    else if (id) flush(id)
    put({ open: null, view: null })
  }

  // Sold, Not sold and the rest need the internet: everything typed goes first, then the result.
  async function act(id0, run) {
    let id = real(id0)
    if (st.sheets[id]?.start) change(id, {})
    const ok = await flush(id); id = real(id)
    if (!ok) return { ok: false, text: st.save === 'offline' ? 'No internet right now. Everything you typed is kept here. Try again in a moment.' : st.error || 'Not saved. Try again.' }
    try {
      const r = await run(id)
      if (r?.id) setSheet(id, { ...take(r), full: true, start: null, local: false })
      return { ok: true, id, data: r }
    } catch (e) { return { ok: false, text: noInternet(e) ? 'No internet right now. Everything you typed is kept here. Try again in a moment.' : e.message || 'That didn’t work. Try again.', field: e.hint || null } }
  }
  const drop = id0 => { const id = real(id0); clearTimeout(timers[id]); delete pend[id]; keep(); put({ sheets: omit(st.sheets, id), open: st.open === id ? null : st.open, view: st.open === id ? null : st.view }); state() }

  return {
    get: () => st, sub: f => { subs.add(f); return () => subs.delete(f) }, load, edit, change, open, close, quick, join, quickly: () => put({ open: null, view: 'quick' }), flush: () => Promise.all(Object.keys(pend).map(flush)),
    // Somebody else wrote on it (Athena): read it again, keeping whatever is still unsent here.
    reread: async () => { await load(); if (st.open) await getFull(st.open) },
    list: () => put({ open: null, view: 'list' }), back: () => put({ view: 'list', open: null }),
    find: lead => (lead ? Object.values(st.sheets).find(s => s.lead_id === lead && s.status !== 'wrong') || null : null),
    sold: (id, sale) => act(id, x => api.sold(x, sale)), approved: (id, draft) => act(id, x => api.approved(x, draft)),
    notSold: (id, reason, at) => act(id, x => api.notSold(x, reason, at)),
    wrong: async id => { const x = real(id); clearTimeout(timers[x]); delete pend[x]; keep(); if (busy[x]) await busy[x].catch(() => {}); try { await api.wrong(real(x)); drop(x); return { ok: true } } catch (e) { return { ok: false, text: noInternet(e) ? 'No internet right now. Try again in a moment.' : e.message } } },
    deleteHealth: async id => { const x = real(id); if (pend[x]) { pend[x] = { ...pend[x], health: {} }; keep() } try { await api.deleteHealth(x); setSheet(x, { health: {} }); return { ok: true } } catch (e) { return { ok: false, text: e.message } } },
    stats: days => api.stats(days), forget: () => { pend = {}; keep(); Object.values(timers).forEach(clearTimeout); clearTimeout(again); put({ on: false, ready: false, sheets: {}, open: null, view: null }) },
    retryNow: () => { if (st.save === 'offline') put({ save: 'saving' }); Object.keys(pend).forEach(flush) },
  }
}
// Sign-out: nothing typed on a call stays in this browser.
export function forgetAll(storage) { try { Object.keys(storage).filter(k => k.startsWith(KEEP)).forEach(k => storage.removeItem(k)) } catch { /* nothing kept */ } }
