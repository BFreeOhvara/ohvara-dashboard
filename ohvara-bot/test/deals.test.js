// The bot's flow with Ohvara and Discord faked: a new post goes to #wins once, a repeat doesn't, an edit edits, a
// delete deletes, chatter never reaches Ohvara. P1199: every post carries the logo, the leaderboard posts at 9 PM CT,
// an unnamed number's first deal asks the leaders once, and Add name names it.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'
process.env.DISCORD_WINS_WEBHOOK = 'https://discord.test/api/webhooks/1/w'
process.env.DISCORD_LEADERBOARD_WEBHOOK = 'https://discord.test/api/webhooks/2/b'
process.env.DISCORD_LEADERS_WEBHOOK = 'https://discord.test/api/webhooks/3/l'

let calls, db, nextId
const json = (v, status = 200) => new Response(v == null ? '' : JSON.stringify(v), { status })
beforeEach(() => {
  calls = []; nextId = 900000000000000000n
  db = { wins: {}, state: {}, people: [], named: {}, board: null }
  globalThis.fetch = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null
    calls.push([init.method, url.replace(/\?.*$/, ''), body])
    if (url.startsWith('https://discord.test')) {
      if (init.method === 'POST') return json({ id: String(nextId++) })
      return init.method === 'DELETE' ? new Response(null, { status: 204 }) : json({})
    }
    const fn = url.split('/rpc/')[1]
    if (fn === 'team_win_sync') {
      return json(body.p_deals.map((d, i) => {
        const id = `${body.p_msg}#${i + 1}`
        const old = db.wins[id]
        const state = !old ? 'new' : old.ap === d.ap && old.carrier === d.carrier && old.draft === d.draft ? 'same' : 'changed'
        const sender = body.p_sender
        db.wins[id] = { ...(old || { discord_state: 'pending' }), id, msg: id, name: 'Roos S.', ...d, sender, posted_at: body.p_posted_at,
          matched: sender === '+15125550111', named: !!db.named[sender], ends: sender.slice(-4) }
        return { ...db.wins[id], state }
      }))
    }
    if (fn === 'team_win_revoke') {
      return json(Object.values(db.wins).filter(w => w.id.startsWith(body.p_msg + '#')).map(w => ({ ...w, state: 'gone' })))
    }
    if (fn === 'team_win_discord') {
      const w = db.wins[body.p_win]; w.discord_state = body.p_state; if (body.p_message) w.discord_message_id = body.p_message
      if (body.p_name) w.discord_name = body.p_name
      return json(null)
    }
    if (fn === 'team_board_range') {
      (db.boardCalls ||= []).push(body)
      return json(db.board ?? { team: 'Saint Imperial', rows: [{ rank: 1, name: 'Roos S.', ap: 1440, deals: 1 }], total: { ap: 1440, deals: 1, people: 1 } })
    }
    if (fn === 'team_wa_people') return json(db.people)
    if (fn === 'team_wa_leader_name') {
      const p = db.people.find(x => x.sender_key === body.p_sender); if (p) { p.named = true; p.real_name = body.p_name; p.named_via = 'leader'; p.named_by_name = body.p_by }
      return json({ ok: true, name: body.p_name, old: null, by: body.p_by })
    }
    if (fn === 'team_bot_posted_wins') return json(Object.values(db.wins).filter(w => w.discord_state === 'posted'))
    if (fn === 'team_bot_state_get') return json(db.state[body.p_key] ?? null)
    if (fn === 'team_bot_state_put') { db.state[body.p_key] = body.p_value; return json(null) }
    if (fn === 'team_win_label') return json(null)
    if (fn === 'team_post_save') { if (body.p_body) (db.posts ||= {})[body.p_msg] = body; else delete db.posts?.[body.p_msg]; return json(null) }
    if (fn === 'team_post_get') {
      const p = db.posts?.[body.p_msg]
      const wins = Object.values(db.wins).filter(w => w.id.startsWith(body.p_msg + '#')).map(w => ({ ...w, n: Number(w.id.split('#')[1]) }))
      return json(p || wins.length ? { msg: body.p_msg, body: p?.p_body || null, edited: !!p?.p_edited, sender: wins[0]?.sender || p.p_sender, posted_at: wins[0]?.posted_at || p.p_posted_at, wins } : null)
    }
    if (fn === 'team_posts_blank' || fn === 'team_posts_purge' || fn === 'team_bot_recruits_take' || fn === 'team_bot_calls_take') return json([])
    if (fn === 'team_board_days') return json(db.days || {})
    if (fn === 'team_bot_todo') return json({ post: [], remove: [], rename: db.rename || [] })
    if (fn === 'team_bot_name_notes_take') { const n = db.notes || []; db.notes = []; return json(n) }
    if (fn === 'team_bot_name_note_add') { (db.notes ||= []).push(body.p_note); return json(null) }
    throw new Error('unexpected ' + url)
  }
})

const { handle, sweep, confirmDeal, postNameNotes, retireOldBoard } = await import('../src/deals.js')
const { runReports, leaderboardNow, unnamedUI, nameFromAlert, checkUnnamed, relogoWins, cleanName } = await import('../src/leaders.js')
const post = (id, text) => ({ kind: 'post', id, text, at: Date.now() })
const discordCalls = () => calls.filter(c => c[1].startsWith('https://discord.test'))
const field = (body, n) => (body.embeds[0].description.split('\n').find(l => l.startsWith(`**${n}:**`)) || '').slice(n.length + 5).trim().replace(/^\*\*(.*)\*\*$/, '$1')
const H = 3600 * 1000
const alertsOn = (at = Date.now() - 49 * H) => { db.state.name_alerts = { on: true, on_at: new Date(at).toISOString() } }

test('new post → one #wins message; the same post again → nothing', async () => {
  await handle(post('M1', 'SOLD $1,440 AP MOO FE IMM'), '+15125550111', 'Roos')
  const wins = discordCalls().filter(c => c[1].endsWith('/1/w') && c[0] === 'POST')
  assert.equal(wins.length, 1)
  const b = wins[0][2]
  assert.equal(b.embeds[0].title, 'New deal 🎉')
  assert.deepEqual(b.embeds[0].description.split('\n').map(l => l.match(/^\*\*(\w+):\*\*/)[1]), ['Name', 'AP', 'Draft', 'Carrier'])
  assert.equal(b.embeds[0].fields, undefined, 'no side-by-side fields')
  assert.equal(b.embeds[0].timestamp, new Date(db.wins['M1#1'].posted_at).toISOString(), 'time = the WhatsApp post time')
  assert.deepEqual([field(b, 'Name'), field(b, 'AP'), field(b, 'Draft'), field(b, 'Carrier')], ['Roos S.', '$1,440', 'Immediately', 'Mutual of Omaha'])
  assert.equal(b.embeds[0].footer.text, 'Saint Imperial Group')
  assert.equal(b.flags, undefined, 'a new deal is a normal post (only re-posts are silent)')
  assert.deepEqual(wins[0][2].allowed_mentions, { parse: [] }, 'never pings anyone')
  assert.equal(db.wins['M1#1'].discord_state, 'posted')
  const n = calls.length
  await handle(post('M1', 'SOLD $1,440 AP MOO FE IMM'), '+15125550111', 'Roos')
  assert.equal(discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/1/w')).length, 1, 'no second post')
  assert.ok(calls.slice(n).every(c => !c[1].endsWith('/1/w')))
})

test('edit → the #wins message is edited; delete → it is deleted', async () => {
  await handle(post('M2', 'SOLD $1,440 AP MOO FE IMM'), '+1', 'Roos')
  const msgId = db.wins['M2#1'].discord_message_id
  await handle({ kind: 'edit', id: 'M2', text: 'SOLD $1,200 AP MOO FE IMM', at: Date.now() }, '+1', 'Roos')
  assert.ok(calls.some(c => c[0] === 'PATCH' && c[1].endsWith(`/1/w/messages/${msgId}`) && field(c[2], 'AP') === '$1,200'))
  await handle({ kind: 'delete', id: 'M2', at: Date.now() }, '+1', 'Roos')
  assert.ok(calls.some(c => c[0] === 'DELETE' && c[1].endsWith(`/1/w/messages/${msgId}`)))
})

test('chatter never reaches Ohvara or Discord', async () => {
  await handle(post('M3', 'good morning team, who wants lunch $20'), '+1', 'Roos')
  assert.equal(calls.length, 0)
})

test('every webhook post goes out as Saint Imperial with the logo', async () => {
  await handle(post('L1', 'SOLD $1,440 AP MOO FE IMM'), '+15125550111', 'Roos')
  const p = discordCalls().find(c => c[0] === 'POST' && c[1].endsWith('/1/w'))
  assert.equal(p[2].username, 'Saint Imperial')
  assert.equal(p[2].avatar_url, 'https://saintimperialgroup.com/brand/sig-avatar.png?v=p1201')
})

test('the old pinned leaderboard message is deleted once (the bot\'s own id only)', async () => {
  db.state.discord_board = { message_id: '1582946285793710221' }
  await retireOldBoard()
  await retireOldBoard()
  const del = discordCalls().filter(c => c[0] === 'DELETE')
  assert.equal(del.length, 1)
  assert.ok(del[0][1].endsWith('/2/b/messages/1582946285793710221'))
  assert.ok(db.state.discord_board.retired_at)
})

const at9 = Date.parse('2026-12-18T21:00:00-06:00')        // Fri 9 PM CT
test('9 PM CT: the daily leaderboard posts once, as an embed with the logo', async () => {
  await runReports(Date.parse('2026-12-18T20:59:00-06:00'))
  assert.equal(discordCalls().length, 0, 'not before 9 PM')
  await runReports(at9)
  await runReports(at9 + 60000)
  const posts = discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/2/b'))
  assert.equal(posts.length, 1)
  const e = posts[0][2].embeds[0]
  assert.match(e.title, /Daily leaderboard · Friday, Dec 18/)
  assert.match(e.description, /🥇 \*\*Roos S\.\*\* · \$1,440 AP · 1 deal/)
  assert.equal(posts[0][2].avatar_url, 'https://saintimperialgroup.com/brand/sig-avatar.png?v=p1201')
  assert.equal(db.boardCalls[0].p_from, '2026-12-18T06:00:00.000Z')
  assert.equal(db.boardCalls[0].p_to, '2026-12-19T06:00:00.000Z')
  assert.equal(db.state.board_reports.daily, '2026-12-18')
})

test('a day with no deals is skipped (but marked done)', async () => {
  db.board = { team: 'Saint Imperial', rows: [], total: { ap: 0, deals: 0, people: 0 } }
  await runReports(at9)
  assert.equal(discordCalls().filter(c => c[1].endsWith('/2/b')).length, 0)
  assert.equal(db.state.board_reports.daily, '2026-12-18')
})

test('Sunday 9 PM: daily + weekly (with last week for the change line); Dec 31: monthly', async () => {
  await runReports(Date.parse('2026-12-20T21:00:00-06:00'))
  const posts = discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/2/b')).map(c => c[2].embeds[0].title)
  assert.deepEqual(posts.map(t => t.split(' · ')[0]), ['🏆 Daily leaderboard', '🏆 Weekly leaderboard'])
  assert.equal(db.boardCalls.length, 3, 'day + week + week before')
  assert.equal(db.boardCalls[2].p_from, '2026-12-07T06:00:00.000Z')
  await runReports(Date.parse('2026-12-31T21:00:00-06:00'))
  const titles = discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/2/b')).map(c => c[2].embeds[0].title)
  assert.match(titles.at(-1), /Monthly leaderboard · December 2026/)
})

test('the daily run: no "Still no name" line while alerts are off', async () => {
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 2 }]
  await runReports(at9)
  assert.equal(discordCalls().filter(c => c[1].endsWith('/3/l')).length, 0)
})

test('the daily run lists numbers still without a name 48 h after alerts went on', async () => {
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 2 },
    { sender_key: '+15125558888', ends: '8888', named: false, agent: null, deals: 1 }]
  alertsOn(at9 - 49 * H)
  db.state.name_alerts.seen = { '+15125558888': new Date(at9 - 2 * H).toISOString() }   // new this evening: not yet
  await runReports(at9)
  const l = discordCalls().filter(c => c[1].endsWith('/3/l'))
  assert.equal(l.length, 1)
  assert.doesNotMatch(l[0][2].content, /8888/)
  assert.match(l[0][2].content, /Still no name:\*\* \(•••\) •••-4321 \(2 deals\)/)
})

test('/leaderboard preview posts nothing; post:True posts', async () => {
  const e = await leaderboardNow('weekly', false, Date.parse('2026-12-16T15:00:00-06:00'))
  assert.match(e.title, /Weekly leaderboard · Dec 14 – Dec 20/)
  assert.match(e.footer.text, /^So far/)
  assert.equal(discordCalls().length, 0)
  await leaderboardNow('daily', true)
  assert.equal(discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/2/b')).length, 1)
})

test('alerts off: an unnamed number\'s deals never alert (tracking still runs)', async () => {
  const sent = []
  unnamedUI.send = async (text, sender) => { sent.push([text, sender]); return { channel: 'c', id: 'm' + sent.length } }
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 1 }]
  await handle(post('U1', 'SOLD $1,440 AP MOO FE IMM'), '+15125554321', 'Kay')
  await checkUnnamed(Date.now() + 100 * H)
  assert.equal(sent.length, 0)
  assert.equal(discordCalls().filter(c => c[1].endsWith('/3/l')).length, 0)
  assert.equal(db.wins['U1#1'].discord_state, 'posted', 'the deal still posts')
  assert.ok(db.state.name_alerts.seen['+15125554321'], 'first seen is noted while off')
  unnamedUI.send = null
})

test('alerts on: no alert on the deal itself; one alert once 48 h are up, once per number', async () => {
  const sent = []
  unnamedUI.send = async (text, sender) => { sent.push([text, sender]); return { channel: 'c', id: 'm' + sent.length } }
  const t0 = Date.now()
  db.state.name_alerts = { on: true, on_at: new Date(t0).toISOString() }
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 2, ap: 2340, wa_name: 'kay' },
    { sender_key: '+15125550111', ends: '0111', named: false, agent: 'Ben Agent', deals: 1 },
    { sender_key: '+15125559999', ends: '9999', named: true, real_name: 'Ann Lee', agent: null, deals: 1 }]
  await handle(post('U2', 'SOLD $900 AP Aetna FE IMM'), '+15125554321', 'Kay')
  assert.equal(sent.length, 0, 'not on the deal')
  await checkUnnamed(t0, { force: true })                         // the 5-minute check notes it first
  await checkUnnamed(t0 + 47 * H)
  assert.equal(sent.length, 0, 'not before 48 h')
  await checkUnnamed(t0 + 49 * H)
  await checkUnnamed(t0 + 60 * H)
  assert.equal(sent.length, 1, 'once, only the unnamed non-agent')
  assert.equal(sent[0][0], '🆕 **No name yet after 48 hours:** (•••) •••-4321 (WhatsApp: kay) · 2 deals · $2,340 AP. Who is this?')
  unnamedUI.send = null
})

test('no bot in leaders-chat: the alert goes by webhook with the /name hint', async () => {
  alertsOn()
  db.people = [{ sender_key: '+15125557777', ends: '7777', named: false, agent: null, deals: 1 }]
  db.state.name_alerts.seen = { '+15125557777': new Date(Date.now() - 50 * H).toISOString() }
  await checkUnnamed(Date.now() + 10 * 60000, { force: true })
  const l = discordCalls().filter(c => c[1].endsWith('/3/l'))
  assert.equal(l.length, 1)
  assert.match(l[0][2].content, /•••-7777[\s\S]*saintimperialgroup\.com\/name/)
})

test('/alerts on|off: flips the switch once, records who and when', async () => {
  const { setAlerts } = await import('../src/leaders.js')
  assert.equal((await setAlerts(true, 'Nate', 1000)).changed, true)
  assert.equal((await setAlerts(true, 'Nate', 2000)).changed, false)
  assert.deepEqual([db.state.name_alerts.on, db.state.name_alerts.by, db.state.name_alerts.on_at], [true, 'Nate', new Date(1000).toISOString()])
  await setAlerts(false, 'Roos', 3000)
  assert.equal(db.state.name_alerts.on, false)
})

test('Add name: saves the name (leader-named, locked) and updates the alert', async () => {
  unnamedUI.send = async () => ({ channel: 'c', id: 'm1' })
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 1 }]
  alertsOn(); db.state.name_alerts.seen = { '+15125554321': new Date(Date.now() - 50 * H).toISOString() }
  await checkUnnamed(Date.now() + 10 * 60000, { force: true })
  const r = await nameFromAlert('+15125554321', 'john', 'SMITH', 'Lee')
  assert.match(r.line, /Who is this\?\n✅ Named \*\*John Smith\*\* by Lee\.$/)
  const rpcName = calls.find(c => c[1].endsWith('/team_wa_leader_name'))
  assert.deepEqual([rpcName[2].p_sender, rpcName[2].p_name, rpcName[2].p_by], ['+15125554321', 'John Smith', 'Lee'])
  assert.equal(db.state.unnamed_alerts['+15125554321'].open, false)
  const again = await nameFromAlert('+15125554321', 'Jack', 'Jones', 'Nate')
  assert.match(again.line, /Named \*\*John Smith\*\* by Lee/, 'a second leader sees who named it; nothing changes')
  assert.equal(calls.filter(c => c[1].endsWith('/team_wa_leader_name')).length, 1)
  assert.deepEqual(await nameFromAlert('+15125550000', 'A', 'B', 'Lee'), { error: 'That number isn\'t on the team any more.' })
  unnamedUI.send = null
})

test('Add name refuses junk names', async () => {
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 1 }]
  assert.deepEqual(await nameFromAlert('+15125554321', 'J0hn', 'Smith', 'Lee'), { error: 'Type a first and last name (letters only).' })
  assert.equal(cleanName('mary ann', "o'neil-ruiz"), "Mary Ann O'Neil-Ruiz")
  assert.equal(cleanName('', 'Smith'), null)
})

test('a number named another way closes its alert (who named it)', async () => {
  const edits = []
  unnamedUI.send = async () => ({ channel: 'c', id: 'm9' })
  unnamedUI.edit = async (ref, text, withButton) => edits.push([ref.id, text, withButton])
  db.people = [{ sender_key: '+15125554321', ends: '4321', named: false, agent: null, deals: 1 }]
  alertsOn(); db.state.name_alerts.seen = { '+15125554321': new Date(Date.now() - 50 * H).toISOString() }
  await checkUnnamed(Date.now() + 10 * 60000, { force: true })
  assert.equal(edits.length, 0, 'alert sent, still open')
  assert.equal(edits.length, 0, 'still unnamed: left open')
  Object.assign(db.people[0], { named: true, real_name: 'Kayla Moore', named_via: 'self' })
  await checkUnnamed(Date.now() + 20 * 60000, { force: true })
  assert.deepEqual(edits[0].slice(0, 1).concat(edits[0][2]), ['m9', false])
  assert.match(edits[0][1], /✅ Named \*\*Kayla Moore\*\* \(they added it themselves\)\./)
  assert.equal(db.state.unnamed_alerts['+15125554321'].open, false)
  unnamedUI.send = null; unnamedUI.edit = null
})

test('logo: old #wins posts are re-posted once (new post first, then the old one deleted)', async () => {
  await handle(post('R1', 'SOLD $1,440 AP MOO FE IMM'), '+15125550111', 'Roos')
  const old = db.wins['R1#1'].discord_message_id
  const n = calls.length
  const r = await relogoWins()
  assert.equal(r.n, 1)
  const after = calls.slice(n).filter(c => c[1].startsWith('https://discord.test'))
  assert.deepEqual(after.map(c => c[0]), ['POST', 'DELETE'])
  assert.ok(after[1][1].endsWith(`/messages/${old}`))
  assert.notEqual(db.wins['R1#1'].discord_message_id, old)
})

test('a leader names the sender → their old #wins post is re-worded, and remembered', async () => {
  await handle(post('M4', 'SOLD $900 AP Aetna FE 1/3'), '+15125550999', 'Roos 💸')
  const w = db.wins['M4#1']
  assert.equal(w.discord_name, 'Roos S.')
  db.rename = [{ ...w, name: 'Rosalind S.' }]
  await sweep()
  assert.ok(calls.some(c => c[0] === 'PATCH' && c[1].endsWith(`/1/w/messages/${w.discord_message_id}`) && field(c[2], 'Name') === 'Rosalind S.' && field(c[2], 'Carrier') === 'Aetna'))
  assert.equal(db.wins['M4#1'].discord_name, 'Rosalind S.')
})

test('P1205: a name changes → the leaderboard posts already out are edited to the new name', async () => {
  await runReports(at9)
  const id = db.state.board_posts[0].id
  assert.ok(id, 'board post remembered')
  db.board = { team: 'Saint Imperial', rows: [{ rank: 1, name: 'Rosalind Smith', ap: 1440, deals: 1 }], total: { ap: 1440, deals: 1, people: 1 } }
  await handle(post('M5', 'SOLD $900 AP Aetna FE 1/3'), '+15125550999', 'Roos')
  db.rename = [{ ...db.wins['M5#1'], name: 'Rosalind Smith' }]
  db.days = { '2026-12-18': 'renamed' }                       // the day's fingerprint carries the names
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())
  db.state.board_reports = { daily: today, weekly: today, monthly: today }   // run after 9 PM: today's own board isn't this test's
  await sweep()
  const e = calls.find(c => c[0] === 'PATCH' && c[1].endsWith(`/2/b/messages/${id}`))
  assert.ok(e, 'board edited in place (not re-posted)')
  assert.match(e[2].embeds[0].description, /Rosalind Smith/)
  assert.equal(discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/2/b')).length, 1)
  db.rename = []
  const n = calls.length
  await sweep()
  assert.ok(!calls.slice(n).some(c => c[0] === 'PATCH' && c[1].includes('/2/b/')), 'no rename → no edit')
})

test('not approved: nothing saved, nothing posted', async () => {
  await handle(post('M5', '$2,283.36 / Trans term underwriting / Imm if approved'), '+1', 'Roos')
  assert.equal(calls.length, 0)
})

test('no draft date → leaders asked, nothing counted; a leader confirms IMM → counted once', async () => {
  await handle(post('M6', '$1,200 Americo'), '+15125550999', 'Roos 💸')
  assert.ok(!calls.some(c => c[1].endsWith('/rpc/team_win_sync')), 'not counted yet')
  const ask = discordCalls().find(c => c[1].endsWith('/3/l'))
  assert.match(ask[2].content, /Needs a draft date:\*\* Roos 💸 posted \$1,200 AP · Americo .* Not counted yet/)
  assert.equal(db.state['confirm:M6'].open, true)
  assert.equal(JSON.stringify(db.state['confirm:M6']).includes('Americo'), true)
  const r = await confirmDeal('M6', 'imm', '', 'Lee')
  assert.match(r.line, /✅ Counted, drafts [A-Z][a-z]{2} \d{1,2} \(Lee\)/)
  assert.equal(db.wins['M6#1'].ap, 1200)
  assert.ok(db.wins['M6#1'].draft)
  assert.equal(db.state['confirm:M6'].open, false)
  assert.deepEqual(await confirmDeal('M6', 'imm', '', 'Lee'), { error: 'Already handled.' })
})

test('a leader types a date, or says don\'t count', async () => {
  await handle(post('M7', '$1,000 Ethos'), '+1', 'Roos')
  assert.deepEqual(await confirmDeal('M7', 'date', 'soon', 'Lee'), { error: 'I couldn\'t read that date. Type it like 1/3.' })
  await confirmDeal('M7', 'date', '1/3', 'Lee')
  assert.match(db.wins['M7#1'].draft, /^\d{4}-01-03$/)
  await handle(post('M8', '$1,000 Ethos'), '+1', 'Roos')
  const r = await confirmDeal('M8', 'skip', '', 'Lee')
  assert.match(r.line, /🚫 Not counted \(Lee\)/)
  assert.equal(db.wins['M8#1'], undefined)
})

test('the agent edits in the date → counted, and the leaders question closes', async () => {
  await handle(post('M9', '$1,000 Ethos'), '+1', 'Roos')
  await handle({ kind: 'edit', id: 'M9', text: '$1,000 Ethos 1/3', at: Date.now() }, '+1', 'Roos')
  assert.match(db.wins['M9#1'].draft, /-01-03$/)
  assert.equal(db.state['confirm:M9'].open, false)
})

test('P1196: a name saved on the /name page → one masked line in leaders-chat, once', async () => {
  db.notes = [{ kind: 'saved', name: 'John Smith', ends: '1234' }, { kind: 'moved', name: 'John Smith', from_ends: '1234', ends: '5678' },
              { kind: 'renamed', name: 'Jane Doe', old_name: 'Jane Doo', ends: '0103' }, { name: 'Old Note', ends: '0001', us: true }]
  await sweep()
  const lines = discordCalls().filter(c => c[1].endsWith('/3/l')).map(c => c[2].content)
  assert.deepEqual(lines, ['New name saved: John Smith, (•••) •••-1234', 'John Smith updated their number: (•••) •••-1234 → (•••) •••-5678',
                           'Jane Doo changed their name to Jane Doe, (•••) •••-0103', 'New name saved: Old Note, (•••) •••-0001'])
  assert.ok(!lines.join(' ').match(/512|555/), 'never the whole number')
  calls = []
  await sweep()
  assert.equal(discordCalls().filter(c => c[1].endsWith('/3/l')).length, 0, 'not posted twice')
})

test('P1196: Discord down → the name notes go back and post next minute', async () => {
  db.notes = [{ name: 'John Smith', ends: '1234', us: true }, { name: 'Ann Lee', ends: '5678', us: true }]
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => (url.includes('/3/l') ? new Response('{}', { status: 500 }) : real(url, init))
  await postNameNotes()
  globalThis.fetch = real
  assert.deepEqual(db.notes.map(n => n.name), ['John Smith', 'Ann Lee'])
  await postNameNotes()
  assert.equal(discordCalls().filter(c => c[1].endsWith('/3/l') && /New name saved/.test(c[2].content)).length, 2)
  assert.deepEqual(db.notes, [])
})

// ── P1222: Needs a carrier ─────────────────────────────────────────────────────────────────────────────────────────
const { confirmCarrier, reopenCarrier, confirmUI, backfillCarriers, health: botHealth } = await import('../src/deals.js')
const { loadAliases } = await import('../src/carriers.js')
const D = (amount, carrier_text, carrier, draft) => ({ amount, basis: 'annual', carrier_text, carrier, draft })
const ai = (...deals) => ({ aiRead: async () => ({ kind: 'approved_deal', deals }) })
const card = id => { const c = discordCalls().filter(x => x[0] === 'PATCH' && x[1].includes('/1/w/messages/')).at(-1); return c && field(c[2], id) }
async function withAI(fn) {
  const ui = []
  process.env.ANTHROPIC_API_KEY = 'test'
  confirmUI.send = async (text, msg, u) => { ui.push(['send', text, msg, u]); return { channel: 'c', id: 'd1' } }
  confirmUI.edit = async (ref, text, msg, u) => { ui.push(['edit', text, msg, u]) }
  await loadAliases({ force: true })
  try { await fn(ui) } finally { delete process.env.ANTHROPIC_API_KEY; confirmUI.send = null; confirmUI.edit = null }
}

test('P1222: unreadable carrier → counted, card blank, leaders asked; a pick edits the card and teaches the word', () => withAI(async ui => {
  await handle(post('C1', '$900 / Zephyrr / 1/4'), '+1', 'Selena', ai(D(900, 'Zephyrr', '', '1/4')))
  assert.equal(db.wins['C1#1'].carrier, null, 'counted right away')
  const first = discordCalls().find(c => c[0] === 'POST' && c[1].endsWith('/1/w'))
  assert.equal(field(first[2], 'Carrier'), '')
  assert.equal(ui.length, 1)
  assert.match(ui[0][1], /Needs a carrier:\*\* Selena posted \$900 AP · drafts Jan 4 on .*they wrote "Zephyrr".*It's counted/)
  assert.deepEqual([ui[0][3].draft, ui[0][3].carrier, ui[0][3].change], [false, 0, null])
  const r = await confirmCarrier('C1', 0, 'Zephyr Life', 'Nate')
  assert.match(r.line, /✅ Carrier: Zephyr Life \(Nate\)\. From now on I read "Zephyrr" as Zephyr Life\.$/)
  assert.deepEqual([r.ui.carrier, r.ui.change], [null, 0])
  assert.equal(card('Carrier'), 'Zephyr Life'); assert.equal(card('AP'), '$900')
  assert.equal(discordCalls().filter(c => c[0] === 'POST' && c[1].endsWith('/1/w')).length, 1, 'edited in place, not re-posted')
  assert.deepEqual(await confirmCarrier('C1', 0, 'Ethos', 'Lee'), { error: 'Already handled.' })
  await handle(post('C2', '$700 / zephyr / 1/5'), '+1', 'Selena', ai(D(700, 'zephyr', '', '1/5')))
  assert.equal(db.wins['C2#1'].carrier, 'Zephyr Life', 'reads it next time')
  assert.equal(ui.length, 1, 'and asks nobody')
}))

test('P1222: a leader\'s typed slang is read too; junk is refused; a wrong pick can be changed or cleared', () => withAI(async () => {
  await handle(post('C3', '$900 Qwerty 1/4'), '+1', 'Selena', ai(D(900, 'Qwerty', '', '1/4')))
  assert.match((await confirmCarrier('C3', 0, '<@123>', 'Nate')).error, /Type the carrier/)
  await confirmCarrier('C3', 0, 'balt', 'Nate')
  assert.equal(db.wins['C3#1'].carrier, 'Baltimore Life')
  const again = await reopenCarrier('C3', 0)
  assert.equal(again.ui.carrier, 0); assert.match(again.line, /Pick the right carrier for \$900 AP/)
  await confirmCarrier('C3', 0, 'Ethos', 'Nate')
  assert.equal(db.wins['C3#1'].carrier, 'Ethos'); assert.equal(db.state.carrier_aliases.qwerty.carrier, 'Ethos', 're-taught')
  await reopenCarrier('C3', 0)
  const blank = await confirmCarrier('C3', 0, null, 'Nate')
  assert.match(blank.line, /➖ Carrier left blank \(Nate\)/)
  assert.equal(db.wins['C3#1'].carrier, null); assert.equal(db.state.carrier_aliases.qwerty, undefined, 'and forgotten')
}))

test('P1222: draft and carrier both missing → one message, either order; nothing counts until the date', () => withAI(async ui => {
  await handle(post('C4', '$900 Qwerty'), '+1', 'Selena', ai(D(900, 'Qwerty', '', '')))
  assert.equal(ui.length, 1)
  assert.match(ui[0][1], /Needs a draft date and a carrier:.*Not counted yet\.\nCarrier for \$900 AP: they wrote "Qwerty"/)
  assert.deepEqual([ui[0][3].draft, ui[0][3].carrier], [true, 0])
  const r = await confirmCarrier('C4', 0, 'Ethos', 'Nate')
  assert.equal(db.wins['C4#1'], undefined, 'still no date: not counted')
  assert.match(r.line, /Still needs a draft date\.$/)
  const d = await confirmDeal('C4', 'date', '1/3', 'Nate')
  assert.equal(db.wins['C4#1'].carrier, 'Ethos'); assert.match(d.line, /✅ Counted, drafts Jan 3 \(Nate\)\.$/)
  await handle(post('C5', '$800'), '+1', 'Selena', ai(D(800, '', '', '')))
  await confirmDeal('C5', 'imm', '', 'Nate')
  assert.equal(db.wins['C5#1'].carrier, null, 'date first: counted, carrier still open'); assert.equal(db.state['confirm:C5'].open, true)
  const s = await confirmDeal('C5', 'skip', '', 'Nate')
  assert.deepEqual(s, { error: 'Already handled.' }, 'can\'t un-count it from here')
}))

test('P1222: two deals, one blank: only that one is asked; same word twice is answered once', () => withAI(async ui => {
  await handle(post('C6', 'x 1'), '+1', 'Selena', ai(D(804, 'Ethos', 'Ethos', '1/4'), D(900, 'Qwerty', '', '1/4')))
  // the fake post text has to hold the words
  assert.equal(ui.length, 1)
  await handle(post('C7', '$804 Ethos 1/4, $900 Qwerty 1/4, $950 qwerty 1/4'), '+1', 'Selena',
    ai(D(804, 'Ethos', 'Ethos', '1/4'), D(900, 'Qwerty', '', '1/4'), D(950, 'qwerty', '', '1/4')))
  assert.equal(ui.at(-1)[3].carrier, 1)
  const r = await confirmCarrier('C7', 1, 'Aetna', 'Nate')
  assert.deepEqual([1, 2, 3].map(n => db.wins[`C7#${n}`].carrier), ['Ethos', 'Aetna', 'Aetna'])
  assert.equal(r.ui.carrier, null)
}))

test('P1222: an edit keeps what the leader filled in; a post that names the carrier wins; a delete closes it', () => withAI(async ui => {
  const edit = (id, text) => ({ kind: 'edit', id, text, at: Date.now() })
  await handle(post('C8', '$900 Qwerty'), '+1', 'Selena', ai(D(900, 'Qwerty', '', '')))
  await confirmDeal('C8', 'date', '1/3', 'Nate'); await confirmCarrier('C8', 0, 'Ethos', 'Nate')
  await handle(edit('C8', '$900 Qwerty!!'), '+1', 'Selena', ai(D(900, 'Qwertyy', '', '')))
  assert.equal(db.wins['C8#1'].carrier, 'Ethos'); assert.match(db.wins['C8#1'].draft, /-01-03$/)
  await handle(post('C8', '$900 Qwerty'), '+1', 'Selena', ai(D(900, 'Qwerty', '', '')))   // WhatsApp re-sends it
  assert.equal(db.wins['C8#1'].carrier, 'Ethos'); assert.equal(db.state['confirm:C8'].open, false)
  await handle(post('C9', '$900 Uiop 1/4'), '+1', 'Selena', ai(D(900, 'Uiop', '', '1/4')))
  await handle(edit('C9', '$900 Americo 1/4'), '+1', 'Selena', ai(D(900, 'Americo', 'Americo', '1/4')))
  assert.equal(db.wins['C9#1'].carrier, 'Americo'); assert.equal(db.state['confirm:C9'].open, false)
  assert.equal(ui.at(-1)[2], null, 'buttons gone')
  await handle({ kind: 'delete', id: 'C8', at: Date.now() }, '+1', 'Selena')
  assert.match(ui.at(-1)[1], /deleted this post/); assert.equal(ui.at(-1)[2], null)
  assert.ok((await reopenCarrier('C8', 0)).error, 'a deleted post can\'t be brought back by a button')
}))

test('P1222: blank wins already saved: known ones fixed and their card edited, the rest asked once', () => withAI(async ui => {
  const w = (id, carrier, extra) => { db.wins[id] = { id, msg: id, name: 'Selena L.', sender: '+1', ap: 1000, draft: '2026-12-21', carrier, posted_at: '2026-12-18T20:20:36Z', discord_state: 'posted', discord_message_id: 'm' + id, ...extra } }
  w('S1#1', null, { ap: 3534.24 }); w('S2#1', null); w('S3#1', 'Ethos'); w('S4#2', null)      // S4#1 was deleted
  w('S5#1', 'Ethos'); w('S5#2', null, { ap: 500 })
  botHealth.confirm_buttons = 'ready'
  db.state.p1222_carriers = { go: true, fixes: { 'S1#1': 'Baltimore Life' } }
  await backfillCarriers()
  assert.equal(db.wins['S1#1'].carrier, 'Baltimore Life'); assert.equal(card('Carrier'), 'Baltimore Life'); assert.equal(card('AP'), '$3,534.24')
  assert.deepEqual(ui.map(u => u[2]), ['S2', 'S5']); assert.match(ui[0][1], /aren't saved, so check it in WhatsApp/)
  assert.equal(ui[1][3].carrier, 1)
  const { fixed, asked, skipped, done_at } = db.state.p1222_carriers
  assert.deepEqual([fixed, asked, skipped], [['S1#1'], ['S2#1', 'S5#2'], ['S4#2']]); assert.ok(done_at)
  assert.equal(db.wins['S5#1'].ap, 1000, 'the other deal in the post is untouched')
  await confirmCarrier('S5', 1, 'Aetna', 'Nate')
  assert.deepEqual([db.wins['S5#1'].carrier, db.wins['S5#2'].carrier], ['Ethos', 'Aetna'])
  await backfillCarriers(); assert.equal(ui.length, 2, 'once')
}))
