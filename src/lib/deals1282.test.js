// P1282 — Submit a deal: the checks before it's sent, the words after, deals kept with no internet, and the leaderboard card.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boardNow, boardTop, createDeals, formOf, moving, placeLine, sameName, sent, ssnShape, statusLine, waText, wrong } from './deals1282.js'
import { memberBoard } from './team1183.js'

const OK = { ...formOf({ first: 'Ana', last: 'Ruiz', ap: 1176, carrier: 'Transamerica', approved: true, draft: '2027-01-03' }) }
test('what the form asks for, in order', () => {
  assert.equal(wrong(OK), null)
  assert.equal(wrong({ ...OK, first: ' ' })[0], 'first'); assert.equal(wrong({ ...OK, last: '' })[0], 'last'); assert.equal(wrong({ ...OK, phone: '555123' })[0], 'phone')
  assert.equal(wrong({ ...OK, ap: '' })[0], 'ap'); assert.equal(wrong({ ...OK, carrier: '' })[0], 'carrier'); assert.equal(wrong({ ...OK, approved: null })[0], 'approved'); assert.equal(wrong({ ...OK, draft: '' })[0], 'draft')
  assert.equal(wrong({ ...OK, approved: false, draft: '' }), null, 'waiting needs no draft date')
})
test('a Social Security number is refused in every box; a plain policy number is not', () => {
  for (const v of ['123-45-6789', '123 45 6789', 'ssn 123.45.6789', '123–45–6789']) assert.ok(ssnShape(v), v)
  for (const v of ['123456789', 'TA-1234567', '(555) 123-4567', 'MO 88-1234']) assert.ok(!ssnShape(v), v)
  for (const k of ['first', 'last', 'ap', 'carrier', 'number']) assert.equal(wrong({ ...OK, [k]: '123-45-6789' })[0], k)
})
test('the same name alone never joins two people', () => {
  const two = [{ kind: 'lead', id: '1', name: 'Ana Ruiz' }, { kind: 'client', id: '2', name: 'ana  ruiz' }, { kind: 'lead', id: '3', name: 'Ana Ruizo' }]
  assert.deepEqual(sameName(OK, two).map(x => x.id), ['1', '2'])
  assert.deepEqual(sameName({ ...OK, isNew: true }, two), []); assert.deepEqual(sameName({ ...OK, person: two[0] }, two), [])
  assert.equal(sent({ ...OK, person: two[0] }).lead_id, '1'); assert.equal(sent({ ...OK, person: two[1] }).policy_id, '2'); assert.equal(sent(OK).lead_id, null)
})
test('it only says what really happened', () => {
  const d = (discord, whatsapp, o = {}) => ({ status: 'approved', discord, whatsapp, ...o })
  assert.equal(statusLine(d('posted', 'posted')), 'Posted to Discord and WhatsApp')
  assert.equal(statusLine(d('posted', 'later')), 'Posted to Discord. WhatsApp gets it when it’s back')
  assert.equal(statusLine(d('waiting', 'waiting', { status: 'waiting' })), 'Saved. It posts once it’s approved')
  assert.doesNotMatch(statusLine(d('posting', 'posting')), /Posted/); assert.doesNotMatch(statusLine(d('posted', 'posting')), /Posted to Discord and/); assert.doesNotMatch(statusLine(d('posted', 'skipped')), /and WhatsApp/)
  assert.doesNotMatch(statusLine(d('posted', 'off')), /WhatsApp/); assert.doesNotMatch(statusLine(d('off', 'off')), /Discord|WhatsApp/)
  assert.match(statusLine(d('typed', 'typed')), /isn’t posted twice/)
  assert.ok(moving(d('posted', 'later'))); assert.ok(!moving(d('posted', 'posted'))); assert.ok(!moving(d('posted', 'off')))
})
test('the WhatsApp words, never the client’s name', () => {
  const w = waText({ first: 'Ana', last: 'Ruiz', ap: 1176, draft: '2027-01-03', carrier: 'Transamerica' }, 'Dana Whitfield')
  assert.equal(w, '🎉 New deal\nDana Whitfield\n$1,176 AP\nDrafts Jan 3\nTransamerica\nSubmitted in Ohvara'); assert.doesNotMatch(w, /Ruiz/)
})

const box = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m } }
const server = () => { const rows = {}; const s = { rows, down: false, calls: 0, no: null, list: async () => { if (s.down) throw new TypeError('Failed to fetch'); return { on: true, deals: Object.values(rows), sheets: [] } },
  submit: async (id, p) => { s.calls += 1; if (s.down) throw new TypeError('Failed to fetch'); if (s.no) throw Object.assign(new Error(s.no), { code: '22023', hint: 'draft' }); rows[id] ||= { id, ...p, status: 'approved', created_at: '2026-12-29' }; return rows[id] } }; return s }
test('no internet: kept on this device, says so, sends once when it’s back, also after closing the page', async () => {
  const api = server(); const storage = box(); const a = createDeals({ api, storage, user: 'u', retry: 5 }); await a.load()
  api.down = true; const id = a.newId(); const r = await a.submit(id, sent(OK))
  assert.ok(r.ok && r.kept); assert.match(statusLine(r.deal), /No internet/); assert.equal(storage.m.size, 1)
  const b = createDeals({ api, storage, user: 'u', retry: 5 }); api.down = false; await b.load(); await new Promise(x => setTimeout(x, 60))
  assert.equal(Object.keys(api.rows).length, 1); assert.equal(b.get().kept.length, 0); assert.equal(storage.m.size, 0)
})
test('a double tap is one deal', async () => {
  const api = server(); const a = createDeals({ api, storage: box(), user: 'u' }); await a.load(); const id = a.newId()
  await Promise.all([a.submit(id, sent(OK)), a.submit(id, sent(OK))]); assert.equal(Object.keys(api.rows).length, 1); assert.equal(a.get().deals.length, 1)
})
test('the server says no: nothing is kept, and it says which box', async () => {
  const api = server(); api.no = 'Check the first draft date'; const a = createDeals({ api, storage: box(), user: 'u' }); await a.load()
  const r = await a.submit(a.newId(), sent(OK)); assert.deepEqual([r.ok, r.field, a.get().kept.length], [false, 'draft', 0])
})

const P = (name, week, month, you = false) => ({ agent_id: name, name, you, week: { ap: week, rank: 0 }, month: { ap: month, rank: 0 } })
const ranked = rows => { for (const p of ['week', 'month']) [...rows].sort((a, b) => b[p].ap - a[p].ap).forEach((r, i) => { r[p].rank = i + 1 }); return rows }
test('the leaderboard card: this week, this month when the week is empty, never zeros', () => {
  const w = boardNow(memberBoard, ranked([P('Ana R.', 3000, 9000), P('Bo T.', 2400, 100), P('You', 1200, 0, true), P('Cy M.', 0, 0)]))
  assert.deepEqual([w.period, w.said, boardTop(w).map(a => a.name)], ['week', null, ['Ana R.', 'Bo T.', 'You']]); assert.equal(placeLine(w), 'You’re #3 this week, $1,200 to pass Bo T.')
  const m = boardNow(memberBoard, ranked([P('Ana R.', 0, 9000), P('You', 0, 0, true)]))
  assert.equal(m.period, 'month'); assert.match(m.said, /Nobody has a sale this week/); assert.equal(boardTop(m).length, 1); assert.match(placeLine(m), /not on the board this month yet/)
  const none = boardNow(memberBoard, ranked([P('Ana R.', 0, 0), P('You', 0, 0, true)])); assert.ok(none.empty); assert.equal(boardTop(none).length, 0); assert.equal(none.said, null)
})
