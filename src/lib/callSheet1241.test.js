import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ageOf, dateFrom, FIELDS, fromLead, missing, neededOn, oldNumberWhy, onlyBlanks, privateNumber, REASONS, ENDS, CALL_FOR, sameCaller, shareText, soundsLikeHealth, working } from './callSheet1241.js'
import { createSheets, forgetAll } from './callSheetStore1241.js'
import { readPostRules } from '../../ohvara-bot/src/parse.js'
import { handle } from '../../supabase/functions/athena/core.js'
import { runTool, sent } from '../../supabase/functions/athena/tools.js'
import { deskOf } from '../../supabase/functions/athena/core.js'
import { world, NOW, TZ } from '../../scripts/athenaWorld1235.mjs'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const cases = JSON.parse(read('./callSheetGuard.cases.json'))
const sql = read('../../supabase/migrations/376_p1241_call_sheet.sql'); const sql383 = read('../../supabase/migrations/383_p1249_call_reason.sql'); const sqlTest = read('../../supabase/tests/p1241_call_sheet.sql')

test('numbers that never belong here are refused, everything normal is fine', () => {
  for (const [t, why] of cases.refused) assert.equal(privateNumber(t), why, t)
  for (const t of cases.fine) assert.equal(privateNumber(t), null, t)
})
test('the server runs the same patterns on the same examples', () => {
  const js = privateNumber.toString()
  const mine = [...js.matchAll(/\/((?:\\.|\[[^\]]*\]|[^/\\[])+)\/g?[.,)]/g)].map(m => m[1]).filter(p => p.includes('[0-9]') && p !== '[0-9]')
  assert.ok(mine.length >= 13, `found ${mine.length}`)
  for (const p of mine) assert.ok(sql.includes(p), `not in the migration: ${p}`)
  for (const t of [...cases.refused.map(c => c[0]), ...cases.fine]) assert.ok(sqlTest.includes(`'${t.replace(/'/g, "''")}'`), `not in the SQL test: ${t}`)
})
test('every field is one the server keeps, health apart', () => {
  const keys = name => sql383.match(new RegExp(`${name} constant text\\[\\] := array\\[([^\\]]+)\\]`))[1].match(/'(\w+)'/g).map(x => x.slice(1, -1)).sort()
  assert.deepEqual([...FIELDS.filter(f => f.g === 'info').map(f => f.k), 'ended', 'back'].sort(), keys('info_keys'))
  assert.deepEqual(FIELDS.filter(f => f.g === 'health').map(f => f.k).sort(), keys('health_keys'))
  assert.ok(!FIELDS.some(f => /ssn|social|routing|account|licen/i.test(f.k + f.label)))
})
test('dates as they are said', () => {
  const now = new Date(2026, 11, 23)
  assert.equal(dateFrom('3/4/61', now), '1961-03-04'); assert.equal(dateFrom('03041961', now), '1961-03-04'); assert.equal(dateFrom('3-4-1961', now), '1961-03-04')
  assert.equal(dateFrom('2/30/1961', now), null); assert.equal(dateFrom('3/4', now), null); assert.equal(dateFrom('1/3/27', now), '1927-01-03'); assert.equal(dateFrom('1/3/27', now, false), '2027-01-03')
  assert.equal(ageOf('1961-12-24', now), 64); assert.equal(ageOf('1961-12-23', now), 65); assert.equal(ageOf('', now), null)
})
test('what is still needed', () => {
  assert.equal(missing({ info: {}, health: {} }).length, neededOn({}).length)
  assert.ok(missing({ info: { name: 'A', phone: '555' }, health: {} }).some(m => m.k === 'phone'))
  assert.ok(!missing({ info: { name: 'A', phone: '(312) 555-0142' }, health: { conditions: 'None' } }).some(m => ['phone', 'name', 'conditions'].includes(m.k)))
  assert.deepEqual(onlyBlanks({ name: 'Bea' }, fromLead({ first_name: 'B', last_name: 'X', phone: '3125550142', state: 'IL' })), { phone: '3125550142', state: 'IL' })
})
test('the WhatsApp message reads as one approved deal, with nothing about the client', () => {
  for (const sale of [{ ap: 1176, carrier: 'Transamerica', draft: '2027-01-03' }, { ap: 1176.5, carrier: 'Americo', product: 'Whole life', draft: '2027-01-15' }, { ap: 640, carrier: 'Ethos', draft: '2026-12-28' }]) {
    const t = shareText({ ref: 'QKTBD', info: { name: 'Martha Hill', phone: '3125550142' }, health: { conditions: 'Diabetes' }, sale })
    assert.doesNotMatch(t, /Martha|312|Diabetes/)
    const r = readPostRules(t, { at: Date.parse('2026-12-23T18:00:00Z') })
    assert.equal(r.deals.length, 1, t); assert.equal(r.deals[0].ap, sale.ap); assert.equal(r.deals[0].draft, sale.draft); assert.equal(r.status, 'approved', JSON.stringify(r))
  }
})
test('health words are caught before Athena keeps them, sales words are not', () => {
  for (const t of ['she has diabetes', 'height 5 6', 'smokes a pack', 'takes metformin 500mg', 'had a stroke in 2019']) assert.ok(soundsLikeHealth(t), t)
  for (const t of ['his budget is 80 a month', 'draft on the 3rd', 'beneficiary is her son Luis', 'text Martha I will call at 4', 'sold, 1176 with Transamerica']) assert.ok(!soundsLikeHealth(t), t)
})
test('what is working adds up', () => {
  const w = working([{ lead_type: 'iul', source: 'bought', talked: 4, sales: 1, ap: 900 }, { lead_type: 'iul', source: 'referral', talked: 1, sales: 1, ap: 300 }, { lead_type: null, source: null, talked: 2, sales: 0, ap: 0 }])
  assert.deepEqual(w.map(x => [x.key, x.talked, x.sales, x.ap, x.rate]), [['iul', 5, 2, 1200, null], [null, 2, 0, 0, null]])
  const r = working([{ call_for: 'cash_out', talked: 10, sales: 4, ap: 900 }, { call_for: 'cancel', talked: 9, sales: 3, ap: 300 }], 'call_for')
  assert.deepEqual(r.map(x => [x.label, x.rate]), [['Cash out', 40], ['Cancel', null]])
})

const ID = '11111111-2222-4333-8444-555555555555'
// ── the store ──
const mem = () => { const m = {}; return { setItem: (k, v) => { m[k] = v }, getItem: k => m[k] ?? null, removeItem: k => { delete m[k] }, m } }
const tick = ms => new Promise(r => setTimeout(r, ms))
function server({ fail = () => false } = {}) {
  const db = {}; const calls = []
  return { db, calls, sample: true,
    list: async () => { if (fail()) throw new TypeError('Failed to fetch'); return { on: true, sheets: Object.values(db).map(s => ({ ...s, health: undefined })) } },
    get: async ({ id, lead }) => (id ? db[id] : Object.values(db).find(s => s.lead_id === lead)) || null,
    save: async (id, p) => {
      calls.push([id, structuredClone(p)]); await tick(5); if (fail()) throw new TypeError('Failed to fetch')
      if (p.end) { const o = Object.values(db).find(x => x.info.phone === p.info.phone) || (db[id] = { id, info: {}, health: {}, calls: [], log: [], ref: 'QKTBD' }); if (!o.log.some(g => g.k === p.end.k)) o.log.push(p.end); Object.assign(o.info, p.info); o.status = 'not_sold'; return { ...structuredClone(o), health: undefined, refused: {}, joined: o.id !== id } }
      const same = p.lead_id && !db[id] ? Object.values(db).find(s => s.lead_id === p.lead_id) : null; const k = same?.id || id
      const s = db[k] ||= { id: k, status: 'open', info: {}, health: {}, calls: [], lead_id: p.lead_id || null, ref: 'QKTBD' }
      Object.assign(s.info, p.info); Object.assign(s.health, p.health); if (p.call) s.calls.push(p.call)
      return { ...structuredClone(s), health: undefined, refused: {} }
    },
    sold: async (id, sale) => { db[id].status = 'sold'; db[id].sale = sale; return structuredClone(db[id]) }, wrong: async id => { delete db[id] }, deleteHealth: async id => { db[id].health = {} } }
}
const settle = async s => { for (let i = 0; i < 80 && s.get().save !== 'saved'; i++) await tick(5) }

test('saves as you type; a hang-up halfway loses nothing', async () => {
  const api = server(); const s = createSheets({ api, wait: 5 }); await s.load()
  const id = s.open(); s.edit(id, 'name', 'Mar'); s.edit(id, 'name', 'Martha'); s.edit(id, 'conditions', 'Diabetes'); s.close(); await settle(s)
  assert.equal(api.db[id].info.name, 'Martha'); assert.equal(api.db[id].health.conditions, 'Diabetes'); assert.equal(api.db[id].calls.length, 1)
})
test('opened and closed with nothing typed: no sheet', async () => {
  const api = server(); const s = createSheets({ api, wait: 5 }); await s.load()
  s.open({ lead: { id: 'l1', first_name: 'Bea', last_name: 'Fox', phone: '3125550142' } }); s.close(); await tick(20)
  assert.equal(Object.keys(api.db).length, 0); assert.equal(Object.keys(s.get().sheets).length, 0)
})
test('no internet for a minute: kept on this device, sent once by itself, then not kept', async () => {
  let down = false; const store = mem(); const api = server({ fail: () => down }); const s = createSheets({ api, storage: store, wait: 5, retry: 30 }); await s.load()
  const id = s.open(); s.edit(id, 'name', 'Omar'); await settle(s)
  assert.deepEqual(store.m, {}); down = true
  s.edit(id, 'job', 'Nurse'); s.edit(id, 'conditions', 'Asthma'); await tick(40)
  assert.equal(s.get().save, 'offline'); assert.match(Object.values(store.m)[0], /Nurse/)
  assert.match((await s.sold(id, { ap: 1 })).text, /No internet/); assert.equal(api.db[id].status, 'open')
  down = false; await settle(s)
  assert.equal(api.db[id].info.job, 'Nurse'); assert.equal(api.db[id].health.conditions, 'Asthma'); assert.deepEqual(store.m, {})
})
test('the app is closed with no internet: the next visit sends it', async () => {
  let down = false; const store = mem(); const api = server({ fail: () => down }); const s = createSheets({ api, storage: store, wait: 5, retry: 1e6 }); await s.load(); down = true
  const id = s.open(); s.edit(id, 'name', 'Rosa'); await tick(30); down = false
  const t = createSheets({ api, storage: store, wait: 5 }); await t.load(); await settle(t)
  assert.equal(api.db[id].info.name, 'Rosa'); assert.deepEqual(store.m, {})
  forgetAll({ ...store.m, removeItem: () => {} })
})
test('typing while it saves is not lost', async () => {
  const api = server(); const s = createSheets({ api, wait: 1 }); await s.load()
  const id = s.open(); s.edit(id, 'job', 'N'); await tick(4); s.edit(id, 'job', 'Nurse'); await settle(s); await tick(20); await settle(s)
  assert.equal(api.db[id].info.job, 'Nurse'); assert.equal(s.get().sheets[id].info.job, 'Nurse')
})
test('a lead that already has a sheet carries on in it', async () => {
  const api = server(); api.db.old = { id: 'old', status: 'open', info: { job: 'Nurse' }, health: { weight: '150' }, calls: [], lead_id: 'l9' }
  const s = createSheets({ api, wait: 5 }); await s.load(); api.db.old.lead_id = 'l9'
  const id = s.open({ lead: { id: 'l9', first_name: 'Bea', last_name: 'Fox', phone: '3125550142' } })
  assert.equal(id, 'old'); s.edit(id, 'income', '40000'); await settle(s); await tick(10)
  assert.equal(api.db.old.info.name, 'Bea Fox'); assert.equal(s.get().sheets.old.health.weight, '150')
})
test('a couple: two sheets on one lead', async () => {
  const api = server(); const s = createSheets({ api, wait: 5 }); await s.load()
  const a = s.open(); s.edit(a, 'name', 'Omar Diaz'); const b = s.open({ withSheet: a, lead: null }); s.edit(b, 'name', 'Rosa Diaz'); await settle(s); await tick(20); await settle(s)
  assert.notEqual(a, b); assert.equal(api.db[a].info.name, 'Omar Diaz'); assert.equal(api.db[b].info.name, 'Rosa Diaz')
})
test('a private number never leaves the screen', async () => {
  const store = mem(); const api = server(); const s = createSheets({ api, storage: store, wait: 5 }); await s.load()
  const id = s.open(); s.edit(id, 'name', 'Al'); assert.equal(s.edit(id, 'notes', 'ssn 123-45-6789'), 'ssn'); await settle(s)
  assert.ok(!JSON.stringify([api.calls, store.m, s.get().sheets]).includes('6789')); assert.equal(s.get().refused[id].notes, 'ssn')
  assert.equal(s.edit(id, 'notes', 'call after 5'), null); assert.equal(s.get().refused[id].notes, undefined)
})
test('sold sends what was typed first; a wrong number is gone', async () => {
  const api = server(); const s = createSheets({ api, wait: 1000 }); await s.load()
  const id = s.open(); s.edit(id, 'name', 'Al'); const r = await s.sold(id, { ap: 900 })
  assert.equal(r.ok, true); assert.equal(api.db[id].info.name, 'Al'); assert.equal(s.get().sheets[id].status, 'sold')
  const w = s.open(); s.edit(w, 'name', 'Nobody'); assert.equal((await s.wrong(w)).ok, true); await tick(10); assert.equal(api.db[w], undefined); assert.equal(s.get().sheets[w], undefined)
})

// ── P1249: the reason, the old policy, the quick log ──
test('the pick lists are the server’s', () => {
  for (const [k] of CALL_FOR) assert.ok(sql383.match(/p_key = 'call_for' then\n\s+if v not in \(([^)]+)\)/)[1].includes(`'${k}'`), k)
  for (const [k] of [...REASONS, ...ENDS]) if (k !== 'wrong') assert.ok(sql383.includes(`when '${k}' then`), k)
})
test('the old policy is only asked about when one is being replaced', () => {
  const at = r => missing({ info: r ? { replacing: r } : {}, health: {} }).map(m => m.k)
  assert.ok(at().includes('replacing') && !at().includes('old_carrier')); assert.ok(at('yes').includes('old_carrier')); assert.ok(!at('no').includes('old_carrier') && !at('no').includes('replacing'))
  const heard = i => { const l = missing({ info: i, health: {} }).map(m => m.k); return l.includes('old_number') }
  assert.ok(heard({ old_carrier: 'Americo' }), 'Athena heard an old carrier first: shown while the yes or no is open'); assert.ok(!heard({ old_carrier: 'Americo', replacing: 'no' }))
})
test('a policy number may be nine digits, a Social Security number may not', () => {
  for (const v of ['123456789', 'TA-44821', 'U1234567', '00012345678']) assert.equal(oldNumberWhy(v), null, v)
  assert.equal(oldNumberWhy('123-45-6789'), 'ssn'); assert.equal(oldNumberWhy('ssn 123456789'), 'ssn'); assert.equal(oldNumberWhy('acct 00123456'), 'bank')
})
test('the same caller: phone and first name, a couple on one phone stays two', () => {
  const s = { a: { id: 'a', status: 'sold', info: { name: 'Al Reed', phone: '3125550142' } }, b: { id: 'b', status: 'open', info: { name: 'Al R', phone: '(312) 555-0142' } }, c: { id: 'c', status: 'open', info: { name: 'Bea Reed', phone: '3125550142' } } }
  assert.equal(sameCaller(s, { phone: '3125550142', name: 'al' }).id, 'b'); assert.equal(sameCaller(s, { phone: '3125550142', name: 'Bea' }).id, 'c'); assert.equal(sameCaller(s, { phone: '3125550142', name: 'Cy' }), null); assert.equal(sameCaller(s, { phone: '312555' }), null)
})
test('quick log: one trip; the same caller twice is one record', async () => {
  const api = server(); const s = createSheets({ api, wait: 5 }); await s.load()
  const a = await s.quick({ info: { phone: '3125550142', name: 'Al', call_for: 'cancel' }, reason: 'no' }); assert.equal(a.ok, true); assert.equal(api.calls.length, 1)
  const b = await s.quick({ info: { phone: '3125550142', name: 'Al', call_for: 'questions' }, reason: 'helped' }); assert.equal(b.joined, true); assert.equal(b.id, a.id)
  assert.equal(Object.keys(s.get().sheets).length, 1); assert.equal(api.db[a.id].log.length, 2)
  s.open({ id: a.id }); s.edit(a.id, 'job', 'Nurse'); await settle(s); assert.equal((await s.sold(a.id, { ap: 900 })).ok, true); assert.equal(api.db[a.id].info.name, 'Al')
})
test('quick log with no internet: kept, then sent once by itself, even after a restart', async () => {
  let down = true; const store = mem(); const api = server({ fail: () => down }); const s = createSheets({ api, storage: store, wait: 5, retry: 1e6 }); down = false; await s.load(); down = true
  const r = await s.quick({ info: { phone: '3125550142', name: 'Al', call_for: 'cancel' }, reason: 'busy', back: '2027-01-01T16:00:00Z' })
  assert.equal(r.offline, true); assert.equal(s.get().sheets[r.id].waiting, true); assert.match(Object.values(store.m)[0], /busy/)
  down = false; const t = createSheets({ api, storage: store, wait: 5 }); await t.load(); await settle(t)
  assert.equal(api.db[r.id].log.length, 1); assert.equal(t.get().sheets[r.id].waiting, false); assert.deepEqual(store.m, {})
})
test('a new sheet for someone who has one: joined, nothing typed is lost', async () => {
  const api = server(); api.db.old = { id: 'old', status: 'open', info: { name: 'Al Reed', phone: '3125550142', job: 'Nurse' }, health: { weight: '150' }, calls: [], lead_id: null }
  const s = createSheets({ api, wait: 5 }); await s.load(); const id = s.open(); s.edit(id, 'phone', '3125550142'); s.edit(id, 'job', 'Cook'); s.edit(id, 'income', '900'); s.edit(id, 'doctor', 'Patel'); await settle(s)
  await s.join(id, 'old'); await settle(s)
  assert.equal(s.get().open, 'old'); assert.deepEqual([api.db.old.info.job, api.db.old.info.income, api.db.old.health.doctor, api.db.old.health.weight], ['Nurse', '900', 'Patel', '150']); assert.equal(api.db[id], undefined); assert.equal(s.get().sheets[id], undefined)
})

// ── Athena ──
test('Athena takes the reason, the old policy and the ending; the ending waits for a tap', async () => {
  const w = sheetWorld([{ id: ID, info: {} }]); const desk = await deskFor(w, { key: 'p-leads', sheets: true, sheet: ID })
  const out = await runTool(desk, 'call_sheet', { call_for: 'cash_out', replacing: 'yes', old_carrier: 'Americo', old_number: 'TA-44821', old_plan: 'cancel', effective: '2027-02-01', ended: 'price', back: '2026-12-28' })
  assert.equal(out.ok, true); assert.match(out.next, /Check and save/); assert.equal(w.saves[0].p_patch.end, undefined); assert.equal(w.saves[0].p_patch.info.ended, 'price'); assert.doesNotMatch(JSON.stringify(desk.cards), /Americo|44821/)
  assert.match((await runTool(desk, 'call_sheet', { old_number: '123-45-6789' })).error, /Social Security/)
})

const sheetWorld = (sheets = []) => { const w = world({}); w.saves = []; w.RPC.my_call_sheets = () => ({ on: true, sheets }); w.RPC.call_sheet_save = a => { w.saves.push(a); return { id: a.p_id, info: a.p_patch.info, refused: a.p_patch.info.zip === '1' ? { zip: 'bad' } : {} } }; return w }
const deskFor = (w, page) => deskOf({ ...w.ctx, now: NOW, page })
test('Athena: health and private numbers are stopped before anything is stored or sent', async () => {
  for (const [text, page] of [['she has diabetes', { key: 'p-leads', sheets: true, sheet: ID }], ['start a sheet for Al, he smokes', { key: 'p-leads', sheets: true }], ['his ssn is 123-45-6789', { key: 'p-leads' }]]) {
    const w = sheetWorld(); let called = 0
    await assert.rejects(handle({ action: 'say', text, page, tz: TZ }, { ...w.ctx, now: NOW, call: () => { called++ } }), e => e.shown === true)
    assert.equal(called, 0); assert.ok(!w.log.some(l => l.endsWith('athena_say')), text)
  }
})
test('Athena fills in the open sheet: only what they said, Undo puts it back, the kept line has no answers in it', async () => {
  const w = sheetWorld([{ id: ID, info: { job: 'Driver' } }]); const desk = await deskFor(w, { key: 'p-leads', sheets: true, sheet: ID })
  const out = await runTool(desk, 'call_sheet', { job: 'Nurse', budget: '80', state: '' })
  assert.equal(out.ok, true); assert.deepEqual(w.saves, [{ p_id: ID, p_patch: { info: { budget: '80', job: 'Nurse' } } }].map(x => ({ ...x, p_patch: { info: { job: 'Nurse', budget: '80' } } })))
  const c = desk.cards.at(-1); assert.match(c.what, /job/); assert.doesNotMatch(JSON.stringify(c), /Nurse|"80/); assert.equal(desk.open, null)
  assert.match((await runTool(desk, 'call_sheet', { job: 'Nurse with diabetes' })).error, /health/); assert.match((await runTool(desk, 'call_sheet', { income: 'ssn 123-45-6789' })).error, /Social Security/); assert.equal(w.saves.length, 1)
})
test('Athena starts a sheet when none is open, and says what she couldn’t read', async () => {
  const w = sheetWorld(); const desk = await deskFor(w, { key: 'p-leads', sheets: true })
  const out = await runTool(desk, 'call_sheet', { name: 'Al Reed', zip: '1' })
  assert.match(out.not_saved, /ZIP/); assert.match(desk.open, /^sheet:/); assert.equal(w.saves[0].p_patch.came, 'new')
})
test('her sheet tool only shows where sheets are on, is never strict, and has no health blank', async () => {
  const w = sheetWorld(); const off = await deskFor(w, { key: 'p-leads' }); assert.ok(!sent(off.f).some(t => t.name === 'call_sheet'))
  const on = await deskFor(w, { key: 'p-leads', sheets: true }); const t = sent(on.f).find(x => x.name === 'call_sheet'); assert.ok(t && !t.strict)
  assert.ok(!Object.keys(t.input_schema.properties).some(k => ['height', 'weight', 'tobacco', 'conditions', 'medicines', 'doctor', 'why', 'notes'].includes(k)))
})
