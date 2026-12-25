// P1250 — don't cancel the old policy too early, end to end on a throwaway Ohvara in memory: the real migrations, made-up people.
// Nothing touches live and nothing is sent. Ends by undoing 391 and checking nothing is left.   node scripts/p1250-old.mjs
import { readFileSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'

let n = 0, bad = 0
const ok = (what, pass, more) => { n++; if (!pass) { bad++; console.log('BAD ', what, more === undefined ? '' : JSON.stringify(more)?.slice(0, 700)) } }
const db = await PGlite.create({ extensions: EXTENSIONS })
db.onNotice?.(() => {})
const warns = []
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available)
const mine = rep.failures.filter(f => /p1250|p1240|p1249|p1241/.test(f.file)); ok('the migration applies', !mine.length, mine.map(f => f.message || f.error?.message))
await db.exec('set search_path = public, extensions')
const sql = async (q, a) => (await db.query(q, a, { onNotice: m => { if (/old_policy/.test(m.message || '')) warns.push(m.message) } })).rows
const id = k => `e1250000-0000-4000-8000-00000000000${k}`
const U = { admin: id(1), nate: id(2), ana: id(3), sue: id(4), off: id(5), va: id(6) }
const T = 'b1250000-0000-4000-8000-000000000001', T2 = 'b1250000-0000-4000-8000-000000000002'
const NAME = { admin: 'Ada Admin', nate: 'Nate Lead', ana: 'Ana Alone', sue: 'Sue Served', off: 'Otto Off', va: 'Vic Va' }
for (const [k, u] of Object.entries(U)) await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, $3, $4, now(), now())`,
  [u, `p1250_${k}@example.invalid`, JSON.stringify({ provider: 'email', providers: ['email'], role: 'agent' }), JSON.stringify({ full_name: NAME[k] })])
await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, has_servicing = false, timezone = 'America/Chicago' where id::text like 'e1250000%'`)
await sql(`update profiles set role = 'admin' where id = $1`, [U.admin]); await sql(`update profiles set role = 'fulfillment' where id = $1`, [U.va])
await sql(`update profiles set has_servicing = true, billing_exempt = true where id = $1`, [U.sue])
await sql(`insert into agent_team_settings (id) values (true) on conflict do nothing`)
await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, call_sheets_on) values ($1, 'Test', $2, 'house', 'active', true, true), ($3, 'Second', $4, 'house', 'active', true, false)`, [T, U.nate, T2, U.off])
await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin'), ($1, $3, 'member', 'admin'), ($1, $4, 'member', 'admin'), ($5, $6, 'leader', 'admin')`, [T, U.nate, U.ana, U.sue, T2, U.off])
const as = (u, q, a) => db.transaction(async t => { await t.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [u ? 'authenticated' : 'anon', JSON.stringify(u ? { sub: u, role: 'authenticated' } : { role: 'anon' })]); return (await t.query(q, a)).rows })
const call = async (u, fn, ...a) => (await as(u, `select ${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')}) as r`, a))[0].r
const no = async (what, p, re) => { try { await p; ok(what, false, 'was allowed') } catch (e) { ok(what, !re || re.test(e.message), e.message) } }
const today = (await sql('select old_policy_day()::text d'))[0].d, back = k => new Date(Date.parse(`${today}T12:00:00Z`) - k * 86400000).toISOString().slice(0, 10)
let ph = 5125550200, sh = 0
const sheetId = () => `51250000-0000-4000-8000-${String(++sh).padStart(12, '0')}`
// a sold call sheet, the way an agent does it
const sell = async (u, name, x = {}) => {
  const s = x.id || sheetId(), phone = x.phone || String(++ph)
  await call(u, 'call_sheet_save', s, JSON.stringify({ info: { name, phone, state: 'TX', city: 'Austin', replacing: 'yes', old_carrier: 'Globe Life', old_number: `GL${phone}`, old_plan: 'cancel', ...x.info } }))
  const r = await call(u, 'call_sheet_sold', s, JSON.stringify({ ap: 1200, carrier: 'Americo', policy_number: x.num === undefined ? `AM${phone}` : x.num, draft: x.draft || back(-5), approved: 'true' }))
  return { s, phone, name, pid: r.policy_id }
}
const list = async u => (await call(u, 'my_old_policies')).items
const card = async (u, s) => (await list(u)).find(i => i.sheet === s && i.main)
const act = (u, i, a, p = {}) => call(u, 'old_policy_act', i.id, a, JSON.stringify(p))
const bells = async (u, like = '%') => sql(`select title, detail, link from notifications where profile_id = $1 and type = 'old_policy' and title like $2 order by created_at`, [u, like])
const clear = () => sql('delete from notifications')
const tasks = async pid => sql(`select id, kind, status, note, cancel_reason from servicing_tasks where policy_id = $1 and note like 'Cancel the old%' order by created_at`, [pid])

// a. who gets it
let a = await sell(U.ana, 'Maria Gomez'), c = await card(U.ana, a.s)
ok('a1 sold + replacing: cancel puts one card on the client', (await list(U.ana)).length === 1 && c.state === 'wait' && c.client === a.pid && c.old_car === 'Globe Life' && c.old_num === `GL${a.phone}` && c.first === 'Maria', c)
ok('a2 the old carrier’s number is there', /\d{3}/.test(c.line?.phone || ''), c.line)
ok('a3 nothing said just for making it', (await bells(U.ana)).length === 0)
let k = await sell(U.ana, 'Kay Keep', { info: { old_plan: 'keep' } }), u1 = await sell(U.ana, 'Una Decided', { info: { old_plan: 'undecided' } }), z = await sell(U.ana, 'Nora New', { info: { replacing: 'no' } })
ok('a4 keeping, not decided or not replacing: no card', (await list(U.ana)).length === 1)
ok('a5 only their own', (await list(U.nate)).length === 0 && (await list(U.sue)).length === 0)
ok('a6 off for the other team', (await call(U.off, 'my_old_policies')) === null); await no('a6b and they can’t act', act(U.off, c, 'keep'), /aren.t on/)
await no('a7 another agent can’t touch it', act(U.nate, c, 'keep'), /isn't yours/)
await no('a8 signed out', call(null, 'my_old_policies'), /permission denied/); for (const w of [U.ana, U.admin, U.va]) await no('a9 the table can’t be read', as(w, 'select * from old_policies'), /permission denied/)
await no('a10 the inside functions can’t be called', as(U.ana, `select old_policy_heard('${a.pid}', 'team', '{}')`), /permission denied/); await no('a11 nor the daily one', as(U.ana, 'select old_policy_daily()'), /permission denied/)
await call(U.ana, 'call_sheet_save', u1.s, JSON.stringify({ info: { old_plan: 'cancel' } })); ok('a12 decided later: the card appears', (await card(U.ana, u1.s))?.state === 'wait')
await call(U.ana, 'call_sheet_save', u1.s, JSON.stringify({ info: { old_plan: 'keep' } })); ok('a13 and goes when the sheet says keep', (await card(U.ana, u1.s)).state === 'kept')
await call(U.ana, 'call_sheet_save', u1.s, JSON.stringify({ info: { old_plan: 'cancel' } })); ok('a14 and comes back', (await card(U.ana, u1.s)).state === 'wait')
await call(U.ana, 'call_sheet_save', a.s, JSON.stringify({ info: { address: '1 Main St' } })); ok('a15 other changes on the sheet leave one card', (await list(U.ana)).filter(i => i.sheet === a.s).length === 1)

// b. without Servicing
await no('b1 not before it’s paid', act(U.ana, c, 'done', { on: today }), /isn.t paid/)
await no('b2 paid needs the day it was issued', act(U.ana, c, 'dates', { paid: today }), /issued/); await no('b3 paid can’t come before issued', act(U.ana, c, 'dates', { issued: today, paid: back(3) }), /before/)
await no('b4 not a day that hasn’t come', act(U.ana, c, 'dates', { issued: today, paid: back(-1) }), /already happened/); await no('b5 not a made-up date', act(U.ana, c, 'dates', { issued: '2026-13-40' }), /Check the date/)
await act(U.ana, c, 'dates', { issued: back(4) }); c = await card(U.ana, a.s); ok('b6 issued alone isn’t enough', c.state === 'wait' && c.issued === back(4))
await act(U.ana, c, 'dates', { issued: back(4), paid: back(1) }); c = await card(U.ana, a.s); ok('b7 issued and paid: OK to cancel', c.state === 'ok' && c.paid === back(1) && c.ours === false && c.said === 'agent')
let p = (await sql('select new_issued_on::text i, first_payment_cleared_on::text d from policies where id = $1', [a.pid]))[0]; ok('b8 the client’s record says the same', p.i === back(4) && p.d === back(1), p)
ok('b9 no bell for what they tapped themselves, nothing to our VAs', (await bells(U.ana)).length === 0 && (await tasks(a.pid)).length === 0)
await act(U.ana, c, 'dates', {}); ok('b10 a wrong tap can be taken back', (await card(U.ana, a.s)).state === 'wait'); await act(U.ana, c, 'dates', { issued: back(4), paid: back(1) })
await no('b11 done needs a day', act(U.ana, c, 'done', {}), /day it was cancelled/); await act(U.ana, c, 'done', { on: today }); c = await card(U.ana, a.s); ok('b12 done, with the date', c.state === 'done' && c.done === today && c.done_by === 'agent')
await no('b13 no change of mind after that', act(U.ana, c, 'keep'), /already cancelled/); await act(U.ana, c, 'undone'); ok('b14 a mistaken Done can be undone', (await card(U.ana, a.s)).state === 'ok')
await act(U.ana, c, 'keep'); ok('b15 the client changed their mind', (await card(U.ana, a.s)).state === 'kept'); await act(U.ana, c, 'cancel'); ok('b16 and back again', (await card(U.ana, a.s)).state === 'ok')

// c. declined, withdrawn, first payment missed, and sold again
let d = await sell(U.ana, 'Dan Decline'), dc = await card(U.ana, d.s); await no('c0 only the reasons we know', act(U.ana, dc, 'bad', { why: 'aliens' }), /what happened/)
for (const w of ['declined', 'withdrawn', 'missed']) { await act(U.ana, dc, 'dates', { issued: back(3), paid: back(2) }); await act(U.ana, dc, 'bad', { why: w }); const y = await card(U.ana, d.s); ok(`c1 ${w}: don’t cancel`, y.state === 'bad' && y.bad === w && !y.paid, y) }
await no('c2 and Done says not yet', act(U.ana, dc, 'done', { on: today }), /isn.t paid/); await act(U.ana, dc, 'dates', { issued: back(3), paid: today }); ok('c3 paid after all: OK', (await card(U.ana, d.s)).state === 'ok')
await act(U.ana, dc, 'bad', { why: 'declined' }); let d2 = await sell(U.ana, 'Dan Decline', { phone: d.phone, num: 'AMNEW1' })
let dl = (await list(U.ana)).filter(i => i.first === 'Dan'); ok('c4 sold them another policy: still one card, now on the new one, waiting', dl.length === 1 && dl[0].sheet === d2.s && dl[0].client === d2.pid && d2.pid !== d.pid && dl[0].state === 'wait', dl)
let e = await sell(U.ana, 'Eve Early'), ec = await card(U.ana, e.s); await act(U.ana, ec, 'done', { on: back(1), early: 'true' }); ok('c5 they cancelled it themselves too soon: it can be said', (await card(U.ana, e.s)).state === 'done')
let hus = await sell(U.ana, 'Hal Home'), wif = await sell(U.ana, 'Wanda Home', { phone: hus.phone }); ok('c6 a couple on one phone: a card each', !!(await card(U.ana, hus.s)) && !!(await card(U.ana, wif.s)))

// d. two old policies
let t = await sell(U.ana, 'Tina Two'), tc = await card(U.ana, t.s)
await no('d1 needs a carrier', act(U.ana, tc, 'add', {}), /old carrier/); await no('d2 never a Social Security number', act(U.ana, tc, 'add', { carrier: 'Gerber Life', number: '123-45-6789' }), /Social Security/i); await no('d3 not the same one twice', act(U.ana, tc, 'add', { carrier: 'Globe Life', number: `gl-${t.phone}` }), /already here/)
await act(U.ana, tc, 'add', { carrier: 'Gerber Life', number: 'GB-1' }); let two = (await list(U.ana)).filter(i => i.first === 'Tina'); ok('d4 two, both waiting', two.length === 2 && two.every(i => i.state === 'wait'))
await act(U.ana, two[0], 'dates', { issued: back(2), paid: today }); two = (await list(U.ana)).filter(i => i.first === 'Tina'); ok('d5 one new policy paid: both OK', two.every(i => i.state === 'ok'))
await act(U.ana, two.find(i => !i.main), 'done', { on: today }); await act(U.ana, two.find(i => i.main), 'keep'); two = (await list(U.ana)).filter(i => i.first === 'Tina'); ok('d6 each is its own: one done, one kept', two.find(i => !i.main).state === 'done' && two.find(i => i.main).state === 'kept')

// e. with Servicing: our VAs, once
await clear(); let s = await sell(U.sue, 'Sam Served'), sc = await card(U.sue, s.s); ok('e1 their card says our team', sc.state === 'wait' && sc.ours === true && sc.client === s.pid, sc)
await act(U.sue, sc, 'add', { carrier: 'Gerber Life', number: 'GB-77' }); ok('e2 nothing to our VAs before it’s paid', (await tasks(s.pid)).length === 0)
await act(U.sue, sc, 'dates', { issued: back(2), paid: back(1) }); let tk = await tasks(s.pid); ok('e3 paid: one step for each old policy', tk.length === 2 && tk.every(x => x.kind === 'carrier_call' && x.status === 'requested') && tk.some(x => x.note.includes(`GL${s.phone}`)) && tk.some(x => x.note.includes('GB-77')), tk)
await act(U.sue, sc, 'dates', { issued: back(3), paid: back(1) }); await sql('select old_policy_daily()'); ok('e4 changing the date or the daily run adds nothing', (await tasks(s.pid)).length === 2)
let two2 = (await list(U.sue)).filter(i => i.first === 'Sam'), extra = two2.find(i => !i.main), main = two2.find(i => i.main); await act(U.sue, extra, 'keep'); tk = await tasks(s.pid); ok('e5 changed their mind: our step is called off', tk.filter(x => x.status === 'cancelled').length === 1 && /keeping/.test(tk.find(x => x.status === 'cancelled').cancel_reason) && (await list(U.sue)).find(i => i.id === extra.id).state === 'kept')
ok('e5b and nobody is told our team failed', (await bells(U.sue)).length === 0, await bells(U.sue))
const live = tk.find(x => x.status === 'requested'); await sql(`update servicing_tasks set status = 'in_progress' where id = $1`, [live.id]); await no('e6 not while our team is on the call', act(U.sue, main, 'keep'), /on that call/); ok('e6b the card shows it', (await list(U.sue)).find(i => i.id === main.id).on_it === true)
await sql(`update servicing_tasks set status = 'done', outcome = 'completed', completed_at = now() where id = $1`, [live.id]).catch(() => sql(`update servicing_tasks set status = 'done', outcome = 'completed' where id = $1`, [live.id])); main = (await list(U.sue)).find(i => i.id === main.id)
ok('e7 our team finished: done, with the date, and they’re told', main.state === 'done' && main.done_by === 'vas' && main.done === today && (await bells(U.sue, '%is cancelled')).length === 1, [main, await bells(U.sue)]); await no('e8 the agent can’t undo our team’s', act(U.sue, main, 'undone'), /Our team/)
let f = await sell(U.sue, 'Fay Fail'), fc = await card(U.sue, f.s); await act(U.sue, fc, 'dates', { issued: back(2), paid: back(1) }); await sql(`update servicing_tasks set status = 'done', outcome = 'could_not_complete' where policy_id = $1`, [f.pid]); fc = await card(U.sue, f.s)
ok('e9 our team couldn’t: it’s theirs, and they’re told', fc.state === 'ok' && fc.ours === false && fc.couldnt === true && (await bells(U.sue, 'Our team couldn%')).length === 1, fc); await sql('select old_policy_daily()'); ok('e10 and no second step', (await tasks(f.pid)).length === 1)

// f. heard, not tapped
await clear(); let g = await sell(U.sue, 'Gil Grace'), ev = null; await sql(`update policies set new_issued_on = $2, first_payment_cleared_on = $3 where id = $1`, [g.pid, back(5), back(2)]); let gc = await card(U.sue, g.s)
ok('f1 our team marked it: OK, told, one step', gc.state === 'ok' && gc.said === 'team' && (await bells(U.sue, 'OK to cancel Gil G.%')).length === 1 && (await tasks(g.pid)).length === 1, [gc, await bells(U.sue)])
await sql(`select payment_missed_record($1, $2::date, 'email')`, [g.pid, today]); gc = await card(U.sue, g.s); tk = await tasks(g.pid); ok('f2 a missed payment: back to don’t cancel, our step called off, told', gc.state === 'bad' && gc.bad === 'missed' && tk[0].status === 'cancelled' && (await bells(U.sue, "Don't cancel%")).length === 1, [gc, tk, await bells(U.sue)])
await sql(`update payment_missed_events set resolved_at = now(), resolution = 'paid' where policy_id = $1`, [g.pid]); gc = await card(U.sue, g.s); tk = await tasks(g.pid); ok('f3 paid after all: OK again, one open step', gc.state === 'ok' && tk.filter(x => x.status === 'requested').length === 1, [gc, tk])
let h = await sell(U.ana, 'Hugh Hears'); const mail = (kind, x = {}) => sql(`insert into payment_intake_emails (agent_id, message_id, notice_kind, status, policy_id) values ($1, $2, $3, $4, $5) returning id`, [U.ana, `m${Math.random()}`, kind, kind === 'paid' ? 'paid_notice' : 'unmatched', x.pid === undefined ? h.pid : x.pid])
await clear(); await mail('paid'); let hc = await card(U.ana, h.s); ok('f4 a carrier’s “payment received”: paid, still asks if it’s issued', hc.state === 'wait' && hc.paid === today && hc.said === 'notice' && !hc.issued, hc); await no('f4b a carrier’s date isn’t the agent’s to wipe', act(U.ana, hc, 'dates', {}), /came from the carrier/)
await act(U.ana, hc, 'dates', { issued: today, paid: today }); ok('f5 issued: OK', (await card(U.ana, h.s)).state === 'ok'); await mail('other', { pid: null })
// Eterna
await clear(); await sql(`insert into save_teams (team_id, is_on) values ($1, true)`, [T]); await sql(`insert into team_people (team_id, name, step, agent_id, states) values ($1, 'Ana Alone', 'selling', $2, '{TX}') on conflict do nothing`, [T, U.ana])
const pers = (await sql(`select id from team_people where agent_id = $1 limit 1`, [U.ana]))[0].id
const eterna = (num, cls, word, on = today) => sql(`select save_apply($1, $2::date, $3, $4::jsonb, null)`, [T, today, pers, JSON.stringify({ key: num, num, first: 'Ivy', last1: 'I', car: 'Americo', cls, word, at: on })])
let i = await sell(U.ana, 'Ivy Issue', { num: 'ET100' }); await eterna('ET100', 'pending', 'Pending'); ok('g1 pending: nothing', (await card(U.ana, i.s)).state === 'wait' && (await bells(U.ana)).length === 0)
await eterna('ET100', 'approved', 'UW APPROVED'); ok('g2 approved isn’t issued', !(await card(U.ana, i.s)).issued); await eterna('ET100', 'ok', 'Active'); let ic = await card(U.ana, i.s); ok('g3 “active” isn’t paid', ic.state === 'wait' && ic.issued === today && !ic.paid, ic)
await eterna('ET100', 'ok', 'EFF PAID'); ic = await card(U.ana, i.s); ok('g4 “EFF PAID”: OK, and told to call', ic.state === 'ok' && ic.said === 'eterna' && /Call Globe Life with them/.test((await bells(U.ana, 'OK to cancel Ivy I.%'))[0]?.detail || ''), [ic, await bells(U.ana)])
await eterna('ET100', 'approved', 'PAYMENT PROCESSING'); ic = await card(U.ana, i.s); ok('g5 Eterna took it back: don’t cancel yet', ic.state === 'wait' && !ic.paid, ic)
for (const [cls, word, want] of [['declined', 'UW DECLINED', 'declined'], ['lapsed', 'Withdrawn', 'withdrawn'], ['missed', 'NSF', 'missed'], ['lapsed', 'Lapsed', 'lapsed']]) { await eterna('ET100', cls, word); const y = await card(U.ana, i.s); ok(`g6 Eterna says ${word}: don’t cancel, told`, y.state === 'bad' && y.bad === want && (await bells(U.ana, "Don't cancel Ivy%")).length > 0, y); await clear() }
await eterna('ET100', 'ok', 'EFF PAID'); ok('g7 good again: OK', (await card(U.ana, i.s)).state === 'ok')

// h. the cancel call Submit booked, and the gate
await clear(); await sql(`update app_settings set submit_live = true`); let b = await sell(U.sue, 'Bo Booked', { num: null }), bc = await card(U.sue, b.s); ok('h1 not submitted yet: says so', bc.client === null && bc.submit === true && bc.ours === false, bc)
const soon = days => new Date(Date.now() + days * 86400000).toISOString(), bp = '61250000-0000-4000-8000-000000000001', car = (await sql(`select id from carriers where name = 'Globe Life'`))[0].id
await sql(`insert into policies (id, agent_id, status, client_first_name, client_last_name, client_phone, carrier_id, carrier_name, new_carrier_name, fulfillment_assigned, replaced_old_policy, scheduled_call_at, assigned_fulfillment_id, fulfillment_stage) values ($1, $2, 'Submitted', 'Bo', 'Booked', $3, $4, 'Globe Life', 'Americo', true, true, $5, $6, 'Pending')`, [bp, U.sue, `(512) ${b.phone.slice(3, 6)}-${b.phone.slice(6)}`, car, soon(9), U.va])
bc = await card(U.sue, b.s); ok('h2 submitted: the card finds the client and the booked call', bc.client === bp && bc.ours === true && !!bc.booked, bc)
const go = () => sql(`update policies set call_live_since = now() where id = $1`, [bp]); await no('h3 our team can’t start before it’s issued', go(), /Not yet/); await act(U.sue, bc, 'dates', { issued: back(1) }); await no('h4 nor before it’s paid', go(), /Not yet/)
ok('h4b and the gate says why', (await call(U.sue, 'replacement_gate_state', bp)).waiting_for[0] === 'first_payment'); await act(U.sue, bc, 'dates', { issued: back(1), paid: today }); ok('h5 paid: the booked call is the one, no extra step', (await tasks(bp)).length === 0 && (await call(U.sue, 'replacement_gate_state', bp)).open === true)
ok('h5b our VA is told once', (await sql(`select count(*)::int c from notifications where profile_id = $1 and type = 'task_due'`, [U.va]))[0].c === 1, await sql(`select type, title from notifications where profile_id = $1`, [U.va]))
await act(U.sue, bc, 'keep'); p = (await sql('select scheduled_call_at from policies where id = $1', [bp]))[0]; ok('h6 changed their mind: the booked call is let go', p.scheduled_call_at === null, p); await no('h6b and can’t be started', go(), /Not yet/)
await act(U.sue, bc, 'cancel'); ok('h7 cancel after all: a step for our VAs', (await tasks(bp)).filter(x => x.status === 'requested').length === 1)
await sql(`update policies set fulfillment_stage = 'Complete', cancellation_confirmation = 'X1' where id = $1`, [bp]); bc = await card(U.sue, b.s); ok('h8 our VA marks it cancelled: done', bc.state === 'done' && bc.done_by === 'vas', bc)
let w = await sell(U.sue, 'Wes Waits', { num: null }); const wp = bp.replace(/1$/, '2'); await sql(`insert into policies (id, agent_id, status, client_first_name, client_last_name, client_phone, carrier_id, carrier_name, fulfillment_assigned, replaced_old_policy, scheduled_call_at, assigned_fulfillment_id, fulfillment_stage) values ($1, $2, 'Submitted', 'Wes', 'Waits', $3, $4, 'Globe Life', true, true, $5, $6, 'Pending')`, [wp, U.sue, w.phone, car, soon(1), U.va])
await clear(); await sql('select old_policy_daily()'); ok('h9 a call booked for tomorrow that can’t happen: let go, and told', (await sql('select scheduled_call_at x from policies where id = $1', [wp]))[0].x === null && (await bells(U.sue, '%call is off for now')).length === 1, await bells(U.sue))
const plain = bp.replace(/1$/, '3'); await sql(`insert into policies (id, agent_id, status, client_first_name, client_last_name, client_phone, carrier_id, carrier_name, fulfillment_assigned, replaced_old_policy, scheduled_call_at, assigned_fulfillment_id, fulfillment_stage, new_issued_on) values ($1, $2, 'Submitted', 'Pia', 'Plain', '5125559999', $3, 'Globe Life', true, true, $4, $5, 'Pending', $6)`, [plain, U.sue, car, soon(1), U.va, back(1)])
ok('h10 a client with no card: the gate is as it was', (await call(U.sue, 'replacement_gate_state', plain)).open === true && (await sql(`update policies set call_live_since = now() where id = $1 returning id`, [plain])).length === 1)

// i. once a day, how long it's kept, and an account that's deleted
await clear(); let q = await sell(U.ana, 'Quin Quiet', { draft: back(4) }), qc = await card(U.ana, q.s); await sql('select old_policy_daily()'); await sql('select old_policy_daily()'); ok('i1 the draft came and nobody said: asked once', (await bells(U.ana, "Is Quin Q.'s%")).length === 1)
await act(U.ana, qc, 'dates', { issued: back(9), paid: back(4) }); await sql('select old_policy_daily()'); ok('i2 no nudge right away', (await bells(U.ana, 'Quin%two policies')).length === 0); await sql(`update old_policies set ok_at = ok_at - interval '4 days' where id = $1`, [qc.id]); await sql('select old_policy_daily()'); await sql('select old_policy_daily()'); ok('i3 still open 3 days on: one nudge', (await bells(U.ana, 'Quin%two policies')).length === 1, await bells(U.ana))
await sql(`select call_sheet_erase($1)`, [q.s]); qc = (await list(U.ana)).find(x => x.id === qc.id); ok('i4 the sheet’s 90-day erase leaves the card', qc.state === 'ok' && qc.old_car === 'Globe Life')
await act(U.ana, qc, 'done', { on: today }); await sql(`update old_policies set done_on = done_on - 91 where id = $1`, [qc.id]); await sql('select old_policy_daily()'); p = (await sql('select old_num, phone, old_car from old_policies where id = $1', [qc.id]))[0]; ok('i5 90 days after it’s done the number goes', p.old_num === null && p.phone === null && p.old_car === 'Globe Life', p)
await sql(`update old_policies set done_on = done_on - 91 where task_id is not null and done_on is not null`); await sql('select old_policy_daily()'); ok('i6 and from our step’s note', (await sql(`select count(*)::int c from servicing_tasks where id = $1 and note like '%GL%'`, [live.id]))[0].c === 0)
await sql(`update profiles set deleted_at = now() where id = $1`, [U.ana]); ok('i7 an account that’s deleted takes them along', (await sql('select count(*)::int c from old_policies where agent_id = $1', [U.ana]))[0].c === 0)
ok('no warning from a trigger', warns.length === 0, warns)

// j. the undo
const read = f => readFileSync(`supabase/${f}.sql`, 'utf8').replace(/\r/g, ''), undo = read('undo/391_undo'), up = read('migrations/391_p1250_old_policy')
const look = async () => (await db.query(`select md5(string_agg(x, '|' order by x)) h, count(*)::int n, count(*) filter (where x ~ '\\mold_polic')::int left_ from (
  select 'f ' || p.oid::regprocedure || md5(pg_get_functiondef(p.oid)) || coalesce(p.proacl::text, '') x from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  union all select 'c ' || table_name || column_name || data_type || coalesce(column_default, '') || is_nullable from information_schema.columns where table_schema = 'public'
  union all select 'k ' || conrelid::regclass || conname || pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'g ' || tgrelid::regclass || tgname || pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'i ' || indexdef from pg_indexes where schemaname = 'public' union all select 't ' || relname || coalesce(relacl::text, '') || relrowsecurity from pg_class where relnamespace = 'public'::regnamespace
  union all select 'n ' || type || label from notification_types) q`)).rows[0]
await db.exec(undo); const l1 = await look(); await db.exec(up); const l2 = await look(); await db.exec(up); const l3 = await look(); await db.exec(undo); const l4 = await look()
ok('j1 the undo is exact', l1.h === l4.h && l1.h !== l2.h && l1.left_ === 0, [l1, l2, l4]); ok('j2 running it twice is fine', l2.h === l3.h)
const gate = (await db.query(`select proname, md5(replace(prosrc, chr(13), '')) h from pg_proc where proname like 'replacement\\_gate\\_%' order by 1`)).rows; ok('j3 the gate is what’s on live today', gate.find(x => x.proname === 'replacement_gate_closed')?.h === '1df216b01e5c29239c504ce961a02430' && gate.find(x => x.proname === 'replacement_gate_state')?.h === 'ba664eda0aa6091607baf8cda3b9a66a', gate)
console.log(`${n - bad} of ${n} passed`); process.exit(bad ? 1 : 0)
