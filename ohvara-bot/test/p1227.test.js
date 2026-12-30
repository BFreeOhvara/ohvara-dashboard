// P1227: the post's words, edits, second looks and self-correcting leaderboards, with a stand-in for Ohvara that keeps
// deals the way team_win_sync does and builds boards the way team_board_range does (AP, then deals, then name).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.DISCORD_WINS_WEBHOOK = 'https://discord.test/api/webhooks/1/w'
process.env.DISCORD_LEADERBOARD_WEBHOOK = 'https://discord.test/api/webhooks/2/b'
process.env.DISCORD_LEADERS_WEBHOOK = 'https://discord.test/api/webhooks/3/l'
delete process.env.ANTHROPIC_API_KEY

const NAMES = { '+1001': 'Selena L.', '+1002': 'Patrick P.', '+1003': 'Leo T.' }
const ct = s => new Date(`${s}-06:00`).getTime()                                // Central, December
const dayCT = iso => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso))
let db, calls, nextId
const json = (v, status = 200) => new Response(v == null ? '' : JSON.stringify(v), { status })
const live = () => Object.values(db.wins).filter(w => !w.gone)
const winsOf = msg => live().filter(w => w.msg.startsWith(msg + '#')).map(w => ({ ...w, n: Number(w.msg.split('#')[1]) })).sort((a, b) => a.n - b.n)
const fns = {
  team_win_sync(b) {
    const out = b.p_deals.map((d, i) => {
      const id = `${b.p_msg}#${i + 1}`; const o = db.wins[id]
      const state = !o ? 'new' : o.gone ? 'new' : o.ap === d.ap && o.carrier === d.carrier && o.draft === d.draft ? 'same' : 'changed'
      db.wins[id] = { discord_state: 'pending', posted_at: b.p_posted_at, ...o, id, msg: id, ...d, sender: b.p_sender, name: NAMES[b.p_sender], gone: false }
      return { ...db.wins[id], state }
    })
    for (const w of winsOf(b.p_msg)) if (w.n > b.p_deals.length) { db.wins[w.id].gone = true; out.push({ ...db.wins[w.id], state: 'gone' }) }
    return out
  },
  team_win_revoke: b => winsOf(b.p_msg).map(w => { db.wins[w.id].gone = true; return { ...db.wins[w.id], state: 'gone' } }),
  team_win_discord(b) { const w = db.wins[b.p_win]; w.discord_state = b.p_state; if (b.p_message) w.discord_message_id = b.p_message; return null },
  team_board_range(b) {
    const by = {}
    for (const w of live()) if (Date.parse(w.posted_at) >= Date.parse(b.p_from) && Date.parse(w.posted_at) < Date.parse(b.p_to)) { const r = (by[w.sender] ||= { name: w.name, ap: 0, deals: 0 }); r.ap = Math.round((r.ap + w.ap) * 100) / 100; r.deals++ }
    const rows = Object.values(by).sort((x, y) => y.ap - x.ap || y.deals - x.deals || (x.name < y.name ? -1 : 1)).map((r, i) => ({ rank: i + 1, ...r }))
    return { rows: rows.slice(0, b.p_limit), total: { ap: rows.reduce((s, r) => s + r.ap, 0), deals: rows.reduce((s, r) => s + r.deals, 0) } }
  },
  team_board_days() { const d = {}; for (const w of live()) (d[dayCT(w.posted_at)] ||= []).push(`${w.sender}|${w.name}|${w.ap}|${w.posted_at}`); return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.sort().join(';')])) },
  team_post_save(b) { if (b.p_body) db.posts[b.p_msg] = { ...b, p_posted_at: db.posts[b.p_msg]?.p_posted_at || b.p_posted_at }; else delete db.posts[b.p_msg]; return null },
  team_post_get(b) {
    const p = db.posts[b.p_msg]; const w = winsOf(b.p_msg); const any = Object.values(db.wins).find(x => x.msg.startsWith(b.p_msg + '#'))
    return p || any ? { msg: b.p_msg, body: p?.p_body || null, edited: !!p?.p_edited, sender: any?.sender || p.p_sender, posted_at: any?.posted_at || p.p_posted_at, wins: w } : null
  },
  team_posts_blank: () => [...new Set([...live().filter(w => !w.carrier).map(w => w.msg.split('#')[0]), ...Object.entries(db.state).filter(([k, v]) => k.startsWith('confirm:') && v.open).map(([k]) => k.slice(8))])],
  team_posts_purge: () => db.purge?.splice(0) || [],
  team_bot_state_get: b => db.state[b.p_key] ?? null,
  team_bot_state_put(b) { db.state[b.p_key] = b.p_value; return null },
  team_win_label: b => NAMES[b.p_sender] || null,
  team_bot_posted_wins: () => live(), team_bot_todo: () => ({}), team_wa_people: () => [],
  team_bot_name_notes_take: () => [], team_bot_recruits_take: () => [], team_bot_calls_take: () => [],
}
beforeEach(() => {
  db = { wins: {}, posts: {}, state: { carrier_aliases: {} } }; calls = []; nextId = 100n
  globalThis.fetch = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null
    if (url.startsWith('https://discord.test')) {
      if (db.down) return new Response('no', { status: 500 })
      calls.push([init.method, url.replace(/\?.*$/, ''), body])
      return init.method === 'POST' ? json({ id: String(nextId++) }) : init.method === 'DELETE' ? new Response(null, { status: 204 }) : json({})
    }
    const fn = url.split('/rpc/')[1]
    if (!fns[fn]) throw new Error('unexpected ' + url)
    return json(JSON.parse(JSON.stringify(fns[fn](body) ?? null)))
  }
})
const { handle, confirmUI, confirmDeal, confirmCarrier, recheckBlanks, learnedSomething, fixPosts, purgeWords, unreadEdit, quotePost, renameCarriers, health } = await import('../src/deals.js')
const { runReports, correctBoards, leaderboardNow } = await import('../src/leaders.js')
const { loadAliases, findCarrier } = await import('../src/carriers.js')
const { settleCarrier } = await import('../src/ai.js')
const { settle, compare, checkHistory, askPhone } = await import('../src/history.js')

const say = (id, who, when, text, kind = 'post') => handle({ kind, id, text, at: ct(when) }, who, null)
const boardEdits = () => calls.filter(c => c[0] === 'PATCH' && c[1].includes('/2/b/messages/'))
const boardPosts = () => calls.filter(c => c[0] === 'POST' && c[1].endsWith('/2/b'))
const lines = c => c[2].embeds[0].description.split('\n')
async function withUI(fn) {
  const ui = []; health.confirm_buttons = 'ready'
  confirmUI.send = async (t, m, u) => { ui.push(['send', t, m, u]); return { channel: 'c', id: 'd' + m } }
  confirmUI.edit = async (r, t, m, u) => { ui.push(['edit', t, m, u]) }
  await loadAliases({ force: true })
  try { await fn(ui) } finally { confirmUI.send = confirmUI.edit = null }
}

// ── the leaderboard corrects itself ─────────────────────────────────────────────────────────────────────────────────
// Fri Dec 18: Selena $4,883.04, Patrick $4,414.68 and one more $960 waiting for a date (what really happened)
async function friday() {
  await say('S1', '+1001', '2026-12-18T13:08:00', '$4,883.04 Americo 1/1')
  await say('P1', '+1002', '2026-12-18T11:07:00', '$4,414.68 Trans 1/1')
  await say('P2', '+1002', '2026-12-18T13:26:00', '$960 trans')
  await runReports(ct('2026-12-18T21:00:00')); await correctBoards(ct('2026-12-18T21:01:00'))
}
test('approved late: two agents swap places on the day it was posted, in place, no new post', () => withUI(async () => {
  await friday()
  assert.match(lines(boardPosts()[0])[0], /🥇 \*\*Selena L\.\*\* · \$4,883\.04/)
  assert.equal(boardEdits().length, 0)
  await confirmDeal('P2', 'date', '12/28', 'Nate')
  await correctBoards(ct('2026-12-19T18:15:00'))
  const e = boardEdits(); assert.equal(e.length, 1)
  assert.match(lines(e[0])[0], /🥇 \*\*Patrick P\.\*\* · \$5,374\.68 AP · 2 deals/)
  assert.match(lines(e[0])[1], /🥈 \*\*Selena L\.\*\*/)
  assert.match(e[0][2].embeds[0].description, /Team total:\*\* \$10,257\.72 AP · 3 deals\n👑 Top closer today: \*\*Patrick P\./)
  assert.deepEqual(e[0][2].allowed_mentions, { parse: [] }); assert.equal(boardPosts().length, 1)
  await correctBoards(ct('2026-12-19T18:16:00')); assert.equal(boardEdits().length, 1, 'nothing changed → nothing edited')
}))
test('an edited amount and a deleted deal correct the board; a tie goes to more deals, then name', () => withUI(async () => {
  await friday()
  await say('S1', '+1001', '2026-12-18T21:30:00', '$4,000 Americo 1/1', 'edit'); await correctBoards(ct('2026-12-18T21:31:00'))
  assert.match(lines(boardEdits().at(-1))[0], /🥇 \*\*Patrick P\./)
  await say('S1', '+1001', '2026-12-18T21:40:00', '$4,414.68 Americo 1/1', 'edit'); await correctBoards(ct('2026-12-18T21:41:00'))
  assert.match(lines(boardEdits().at(-1))[0], /🥇 \*\*Patrick P\./); assert.match(lines(boardEdits().at(-1))[1], /🥈 \*\*Selena L\.\*\* · \$4,414\.68/)
  await say('S1', '+1001', '2026-12-18T21:45:00', '$4,414.68 Americo 1/1 + $0', 'edit')
  await say('S1', '+1001', '2026-12-18T21:50:00', '$4,000 Americo 1/1\n$414.68 Ethos 1/1', 'edit'); await correctBoards(ct('2026-12-18T21:51:00'))
  assert.match(lines(boardEdits().at(-1))[0], /🥇 \*\*Selena L\.\*\* · \$4,414\.68 AP · 2 deals/, 'same AP: more deals first')
  await handle({ kind: 'delete', id: 'S1', at: ct('2026-12-18T22:00:00') }, '+1001', null); await correctBoards(ct('2026-12-18T22:01:00'))
  assert.equal(lines(boardEdits().at(-1))[0], '🥇 **Patrick P.** · $4,414.68 AP · 1 deal'); assert.ok(!db.posts.S1, 'its words are gone too')
}))
test('week and month edges: only the boards covering that day change, and next week\'s "vs last week" line', () => withUI(async () => {
  await say('W1', '+1001', '2026-12-20T20:00:00', '$1,000 Ethos 1/1')                 // Sunday
  await runReports(ct('2026-12-20T21:00:00'))                                          // daily + weekly
  await say('W2', '+1002', '2026-12-21T09:00:00', '$700 Ethos 1/1')                   // Monday, the next week
  await runReports(ct('2026-12-21T21:00:00')); await correctBoards(ct('2026-12-21T21:01:00'))
  assert.equal(boardPosts().length, 3); assert.equal(boardEdits().length, 0)
  await say('W3', '+1003', '2026-12-20T23:59:00', '$2,000 Ethos 1/1')                 // Sunday 11:59 PM, after the board went up
  await correctBoards(ct('2026-12-21T21:02:00'))
  assert.deepEqual(boardEdits().map(c => c[2].embeds[0].title.replace(/ ·.*/, '')), ['🏆 Daily leaderboard', '🏆 Weekly leaderboard'])
  await runReports(ct('2026-12-27T21:00:00')); await correctBoards(ct('2026-12-27T21:01:00'))
  const week2 = boardPosts().at(-1); assert.match(week2[2].embeds[0].description, /Down \$2,300 AP on last week/)
  let n = boardEdits().length
  await say('W1', '+1001', '2026-12-27T21:05:00', '$500 Ethos 1/1', 'edit'); await correctBoards(ct('2026-12-27T21:06:00'))
  const e = boardEdits().slice(n); assert.equal(e.length, 3); assert.match(e.at(-1)[2].embeds[0].description, /Down \$1,800 AP on last week/)
  // month end: a deal at 11:59 PM on the 31st is December's; one a minute later isn't
  await say('M1', '+1001', '2026-12-31T12:00:00', '$900 Ethos 1/5'); await runReports(ct('2026-12-31T21:00:00')); await correctBoards(ct('2026-12-31T21:01:00'))
  n = boardEdits().length
  await say('M2', '+1003', '2026-12-31T23:59:00', '$300 Ethos 1/5'); await say('M3', '+1003', '2027-01-01T00:00:00', '$9,000 Ethos 1/5')
  await correctBoards(ct('2027-01-01T00:01:00'))
  const dec = boardEdits().slice(n); assert.deepEqual(dec.map(c => c[2].embeds[0].title.replace(/ ·.*/, '')), ['🏆 Daily leaderboard', '🏆 Monthly leaderboard'])
  assert.ok(dec.every(c => !/9,/.test(c[2].embeds[0].description.replace('$900', ''))), 'January\'s deal stays out')
}))
test('Discord down: tried again next minute; not approved never counts; "so far" posts keep their moment', () => withUI(async () => {
  await friday()
  db.down = true; await say('S1', '+1001', '2026-12-18T21:30:00', '$100 Americo 1/1', 'edit'); await correctBoards(ct('2026-12-18T21:31:00'))
  assert.equal(boardEdits().length, 0); db.down = false
  await correctBoards(ct('2026-12-18T21:32:00')); assert.equal(boardEdits().length, 1)
  await say('U1', '+1003', '2026-12-18T22:00:00', '$5,000 Ethos underwriting 1/1'); await correctBoards(ct('2026-12-18T22:01:00'))
  assert.equal(boardEdits().length, 1)
  await leaderboardNow('daily', true, ct('2026-12-18T22:05:00'))
  await say('L1', '+1003', '2026-12-18T22:30:00', '$5,000 Ethos 1/1'); await correctBoards(ct('2026-12-18T22:31:00'))
  assert.equal(boardEdits().length, 2, 'only the 9 PM board'); assert.match(lines(boardEdits().at(-1))[0], /Leo T\./)
}))

// ── edits, words, slang ─────────────────────────────────────────────────────────────────────────────────────────────
test('an edit updates AP, carrier, date and card; it stays on the day it was posted, and IMM means that day', () => withUI(async () => {
  await say('E1', '+1003', '2026-12-21T23:55:00', '$1190 insta WL\n01/01\nInbound')
  assert.deepEqual([db.wins['E1#1'].ap, db.wins['E1#1'].carrier, db.wins['E1#1'].draft], [1190, 'Fidelity Life (InstaBrain)', '2027-01-01'])
  await say('E1', '+1003', '2026-12-22T00:05:00', '$1192 Ethos WL\nimm\nInbound', 'edit')
  const w = db.wins['E1#1']; assert.deepEqual([w.ap, w.carrier, w.draft, dayCT(w.posted_at)], [1192, 'Ethos', '2026-12-21', '2026-12-21'])
  assert.match(calls.filter(c => c[0] === 'PATCH').at(-1)[2].embeds[0].description, /\$1,192/)
  await say('E1', '+1003', '2026-12-21T23:55:00', '$1190 insta WL\n01/01\nInbound'); assert.equal(db.wins['E1#1'].ap, 1192, 'a re-send of the first version changes nothing')
  // turned into a deal by an edit after midnight: still the day it was posted
  await handle({ kind: 'edit', id: 'E2', text: '$800 Ethos 1/3', at: ct('2026-12-22T00:03:00') }, '+1003', null, { firstAt: ct('2026-12-21T23:58:00') })
  assert.equal(dayCT(db.wins['E2#1'].posted_at), '2026-12-21')
}))
test('correcting only the amount keeps the date and carrier a leader filled in', () => withUI(async () => {
  await say('K1', '+1003', '2026-12-21T10:00:00', 'sold $900'); await confirmDeal('K1', 'date', '1/3', 'Nate'); await confirmCarrier('K1', 0, 'Ethos', 'Nate')
  await say('K1', '+1003', '2026-12-21T10:05:00', 'sold $950', 'edit')
  const w = db.wins['K1#1']; assert.deepEqual([w.ap, w.carrier, w.draft], [950, 'Ethos', '2027-01-03'])
}))
test('only deal posts are kept; the alert quotes the post while it\'s open, and the saved question never holds it', () => withUI(async ui => {
  await say('C1', '+1001', '2026-12-21T10:00:00', 'who wants lunch? $20'); await say('C2', '+1001', '2026-12-21T10:01:00', '$2,000 Ethos pending UW')
  assert.deepEqual(Object.keys(db.posts), [])
  await say('Q1', '+1001', '2026-12-21T10:02:00', 'sold $1,009.80\n*zephyr* @everyone https://x.co')
  assert.match(ui[0][1], /Needs a draft date and a carrier/); assert.match(ui[0][1], /\n> sold \$1,009\.80\n> \\\*zephyr\\\* \\@everyone/); assert.ok(!/https:\/\/x/.test(ui[0][1]))
  assert.ok(!/zephyr/.test(JSON.stringify(db.state['confirm:Q1'])))
  assert.match((await confirmDeal('Q1', 'imm', null, 'Nate')).line, /> sold/, 'still open: still quoted')
  assert.ok(!/zephyr/.test((await confirmCarrier('Q1', 0, 'Ethos', 'Nate')).line), 'answered: the words leave the message')
  assert.equal(quotePost(''), null); assert.ok(quotePost('x'.repeat(3000)).length < 420)
}))
test('words older than 60 days leave a question still open', () => withUI(async ui => {
  await say('O1', '+1001', '2026-12-21T10:02:00', 'sold $1,009.80 zephyr'); db.purge = ['O1']; delete db.posts.O1
  await purgeWords(Date.now() + 9e6); assert.ok(!/zephyr/.test(ui.at(-1)[1])); assert.equal(ui.at(-1)[2], 'O1', 'buttons stay')
}))
test('a learned word fills in the other blank deals and closes their questions', () => withUI(async ui => {
  for (const [id, who] of [['R1', '+1001'], ['R2', '+1002'], ['R3', '+1003']]) await say(id, who, '2026-12-21T10:00:00', `sold $1,000 ${id === 'R3' ? 'nothing' : 'zephyrus'} 1/3`)
  db.state['confirm:R1'].deals[0].raw = 'zephyrus'                                   // what the AI reader marks as the unread word
  await confirmCarrier('R1', 0, 'Aetna', 'Nate')
  assert.equal(await recheckBlanks(), 1)
  assert.equal(db.wins['R2#1'].carrier, 'Aetna'); assert.equal(db.state['confirm:R2'].open, false); assert.match(ui.at(-1)[1], /I read the post again/); assert.equal(ui.at(-1)[2], 'R2')
  assert.equal(db.wins['R3#1'].carrier, null); assert.equal(db.state['confirm:R3'].open, true)
  await confirmCarrier('R3', 0, null, 'Nate'); learnedSomething(); await recheckBlanks(); assert.equal(db.wins['R3#1'].carrier, null, 'left blank by a leader stays blank')
}))
test('"insta" is Fidelity Life (InstaBrain), not a lead source; Balt is Baltimore Life', () => {
  const is = t => findCarrier(t)?.name ?? null
  for (const t of ['$1192 insta WL\n01/01\nInbound', 'Insta', 'instabrain', 'INSTA BRAIN', '$900 insta\ninbound']) assert.equal(is(t), 'Fidelity Life (InstaBrain)', t)
  for (const t of ['$900 insta lead', 'off insta', 'from my insta', 'Instagram', 'insta-lead 1/3', 'insta ad']) assert.equal(is(t), null, t)
  assert.equal(is('$900 Ethos insta lead'), 'Ethos'); assert.equal(is('$1,009.80\nBalt\nImm'), 'Baltimore Life')
  assert.deepEqual(settleCarrier({ carrier_text: 'insta', carrier: 'Instabrain' }, '$900 insta lead 1/3'), { carrier: null })
  assert.deepEqual(settleCarrier({ carrier_text: 'insta', carrier: '' }, '$1192 insta WL'), { carrier: 'Fidelity Life (InstaBrain)' })
})
test('"Fidelity" alone: leaders are asked which one, every time; a leader can\'t answer "Fidelity" either', () => withUI(async ui => {
  await say('F1', '+1003', '2026-12-22T10:00:00', '$900 Fidelity WL\n1/4')
  assert.equal(db.wins['F1#1'].carrier, null, 'counted, no carrier yet')
  assert.match(ui.at(-1)[1], /Needs a carrier.*they wrote "Fidelity"\. Which one: Fidelity Life \(InstaBrain\) or F&G\? It's counted/)
  assert.match((await confirmCarrier('F1', 0, 'fidelity', 'Nate')).error, /Which one/)
  const r = await confirmCarrier('F1', 0, 'F&G', 'Nate')
  assert.equal(db.wins['F1#1'].carrier, 'F&G'); assert.doesNotMatch(r.line, /From now on/); assert.deepEqual(db.state.carrier_aliases, {})
  await say('F2', '+1003', '2026-12-22T11:00:00', '$950 Fidelity\nsold')
  assert.match(ui.at(-1)[1], /Needs a draft date and a carrier.*\nCarrier for \$950 AP: they wrote "Fidelity"\. Which one/)
  assert.ok(db.state['confirm:F2'].open)
}))
test('deals saved under the old names move to the new one: card edited in place, amounts and boards untouched, once', () => withUI(async ui => {
  const row = (id, carrier, ap) => { db.wins[id] = { id, msg: id, sender: '+1003', name: 'Leo T.', ap, carrier, draft: '2027-01-01', posted_at: new Date(ct('2026-12-21T11:04:00')).toISOString(), discord_state: 'posted', discord_message_id: 'm' + id } }
  row('A#1', 'Instabrain', 1192); row('B#1', 'Ethos', 500); row('B#2', 'Fidelity Life', 245.4); row('C#1', 'F&G', 700)
  db.state['confirm:A'] = { msg: 'A', deals: [{ ap: 1192, carrier: 'Instabrain', carrier_by: 'Nate' }] }
  assert.equal(await renameCarriers(), 2); assert.equal(await renameCarriers(), 0)
  assert.deepEqual(['A#1', 'B#1', 'B#2', 'C#1'].map(k => [db.wins[k].carrier, db.wins[k].ap]), [['Fidelity Life (InstaBrain)', 1192], ['Ethos', 500], ['Fidelity Life (InstaBrain)', 245.4], ['F&G', 700]])
  const cards = calls.filter(c => c[0] === 'PATCH'); assert.deepEqual(cards.map(c => c[1].split('/').at(-1)), ['mA#1', 'mB#2'])
  assert.ok(cards.every(c => JSON.stringify(c[2]).includes('Fidelity Life (InstaBrain)'))); assert.ok(!calls.some(c => c[0] !== 'PATCH'))
  assert.equal(db.state['confirm:A'].deals[0].carrier, 'Fidelity Life (InstaBrain)'); assert.equal(ui.length, 0)
}))
test('an edit WhatsApp wouldn\'t open: leaders are told for a deal, nothing for chatter', () => withUI(async () => {
  await say('X1', '+1003', '2026-12-21T11:00:00', '$1190 Ethos 1/1'); calls = []
  await unreadEdit('X1'); await unreadEdit('nope')
  assert.equal(calls.length, 1); assert.match(calls[0][2].content, /Leo T\. edited a deal post.*\$1,190 AP · Ethos/)
}))
test('the two real posts: Leo $1,192 InstaBrain, Selena Baltimore Life; questions close, boards follow, once', () => withUI(async ui => {
  const row = (msg, who, ap, draft, at) => { db.wins[msg + '#1'] = { id: msg + '#1', msg: msg + '#1', sender: who, name: NAMES[who], ap, carrier: null, draft, posted_at: new Date(at).toISOString(), discord_state: 'posted', discord_message_id: 'm' + msg }
    db.state['confirm:' + msg] = { msg, sender: who, sender_name: null, posted_at: new Date(at).toISOString(), name: NAMES[who], open: true, saved: true, log: [], head: 'Needs a carrier', discord: { channel: 'c', id: 'd' }, deals: [{ ap, carrier: null, draft }] } }
  row('LEO', '+1003', 1190, '2027-01-01', ct('2026-12-21T11:04:23')); row('SEL', '+1001', 1009.8, '2026-12-21', ct('2026-12-21T16:33:25'))
  db.state.p1227_fix = { go: true, posts: [{ msg: 'LEO', text: '$1192 insta WL\n01/01\nInbound' }, { msg: 'SEL', text: '$1,009.80\nBalt\nImm' }, { msg: 'GONE', text: '$1 x' }] }
  await runReports(ct('2026-12-21T21:00:00')); await fixPosts(); await correctBoards(ct('2026-12-21T21:01:00'))
  const [l, s] = [db.wins['LEO#1'], db.wins['SEL#1']]
  assert.deepEqual([l.ap, l.carrier, l.draft], [1192, 'Fidelity Life (InstaBrain)', '2027-01-01']); assert.deepEqual([s.ap, s.carrier, s.draft], [1009.8, 'Baltimore Life', '2026-12-21'])
  assert.deepEqual(ui.map(u => u[2]), [null, null]); assert.match(ui[0][1], /Read again from the post: \$1,192 AP · Fidelity Life \(InstaBrain\)/)
  assert.ok(!db.state['confirm:LEO'].open && !db.state['confirm:SEL'].open)
  assert.deepEqual([db.state.p1227_fix.fixed, db.state.p1227_fix.skipped, db.state.p1227_fix.posts], [['LEO', 'SEL'], ['GONE'], undefined])
}))

// ── the check against WhatsApp history ──────────────────────────────────────────────────────────────────────────────
test('history check: lists differences, never-saved and deleted posts; changes no deal; keeps words of saved deals', () => withUI(async () => {
  const G = 'g@g.us'; const T = t => ct(t) / 1000
  const m = (id, t, message) => ({ key: { remoteJid: G, id, fromMe: false, participant: '1001@lid' }, messageTimestamp: T(t), message })
  await say('H1', '+1001', '2026-12-18T10:00:00', '$1,000 Ethos 1/1'); await say('H2', '+1002', '2026-12-18T11:00:00', '$2,000 Ethos 1/1'); await say('H3', '+1003', '2026-12-18T12:00:00', '$3,000 Ethos 1/1')
  db.posts = {}
  const old = [m('H1', '2026-12-18T10:00:00', { conversation: '$1,000 Ethos 1/1' }), m('H2', '2026-12-18T11:00:00', { conversation: '$2,000 Ethos 1/1' }),
    m('e', '2026-12-18T11:05:00', { protocolMessage: { type: 14, key: { id: 'H2' }, editedMessage: { conversation: '$2,500 Ethos 1/1' } } }),
    m('N1', '2026-12-18T11:30:00', { conversation: '$700 Balt 1/2' }), m('c', '2026-12-18T11:31:00', { conversation: 'lunch at 1' }),
    m('d', '2026-12-18T12:01:00', { protocolMessage: { type: 0, key: { id: 'H3' } } }), m('H3', '2026-12-18T12:00:00', { conversation: '$3,000 Ethos 1/1' })]
  const asked = []
  const wa = { group: G, openAt: 1, last: { key: { remoteJid: G, id: 'z' }, at: ct('2026-12-21T10:00:00') }, onHistory: null,
    sock: { fetchMessageHistory: async (n, key, at) => { asked.push([key.id, at]); const p = old.filter(x => x.messageTimestamp * 1000 < at); setTimeout(() => wa.onHistory(p), 1) } } }
  health.whatsapp = 'open'; db.state.p1227_history = { go: true }
  const before = JSON.stringify(db.wins)
  // P1282: told to wait, it starts at the next message heard in the group
  db.state.p1227_history = { go: true, wait: true }; await checkHistory({ ...wa, last: null }, { wait: 50 }); assert.ok(!db.state.p1227_history.done_at)
  await checkHistory(wa, { wait: 50 })
  const r = db.state.p1227_history
  assert.equal(JSON.stringify(db.wins), before, 'no deal changed'); assert.ok(r.done_at)
  assert.deepEqual([r.checked, r.same, r.different.length, r.deleted.length, r.missing.length, r.not_found.length], [3, 1, 1, 1, 1, 0])
  assert.equal(r.different[0].post[0].ap, 2500); assert.deepEqual(r.missing[0].post, [{ ap: 700, carrier: 'Baltimore Life', draft: '2027-01-02' }])
  assert.deepEqual(Object.keys(db.posts).sort(), ['H1', 'H2']); assert.equal(asked[0][0], 'z')
}))
test('history edits apply whatever order they come in', async () => {
  const p = settle([{ key: { id: 'A' }, messageTimestamp: 5, message: { editedMessage: { message: { protocolMessage: { type: 14, key: { id: 'A' }, editedMessage: { conversation: '$5 new' } } } } } }])
  assert.equal(p.A.text, '$5 new')
  assert.equal((await compare({}, { Z: { name: 'x', wins: [{ ap: 1, posted_at: new Date().toISOString() }] } }, async () => [])).not_found.length, 1)
})
test('history: refused by number → the same phone is asked by its lid; any other error stands', async () => {
  const sent = []; const sock = m => ({ authState: { creds: { me: { id: '1555:3@s.whatsapp.net', lid: '777:3@lid' } } }, fetchMessageHistory: async () => { throw new Error(m) }, relayMessage: async (...a) => { sent.push(a) } })
  await askPhone(sock('bad-request'), 50, { remoteJid: 'g@g.us', id: 'Z', fromMe: false }, 5)
  assert.equal(sent[0][0], '777@lid'); assert.equal(sent[0][2].additionalAttributes.category, 'peer')
  const r = sent[0][1].protocolMessage.peerDataOperationRequestMessage.historySyncOnDemandRequest
  assert.deepEqual([r.chatJid, r.oldestMsgId, r.oldestMsgTimestampMs, r.onDemandMsgCount], ['g@g.us', 'Z', 5, 50])
  await assert.rejects(askPhone(sock('Connection Closed'), 50, { id: 'Z' }, 5), /Closed/); assert.equal(sent.length, 1)
})
