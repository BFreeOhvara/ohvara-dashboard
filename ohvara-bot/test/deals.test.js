// The bot's flow with Ohvara and Discord faked: a new post goes to #wins once, a repeat doesn't, an edit edits, a
// delete deletes, chatter never reaches Ohvara, and the leaderboard is posted once then edited in place.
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
  db = { wins: {}, state: {} }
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
        const state = !old ? 'new' : old.ap === d.ap ? 'same' : 'changed'
        db.wins[id] = { ...(old || { discord_state: 'pending' }), id, name: 'Roos S.', ...d }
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
    if (fn === 'team_board') return json({ team: 'Saint Imperial', today: [{ rank: 1, name: 'Roos S.', ap: 1440, deals: 1 }], week: [], month: [] })
    if (fn === 'team_bot_state_get') return json(db.state[body.p_key] ?? null)
    if (fn === 'team_bot_state_put') { db.state[body.p_key] = body.p_value; return json(null) }
    if (fn === 'team_win_label') return json(null)
    if (fn === 'team_bot_todo') return json({ post: [], remove: [], rename: db.rename || [] })
    if (fn === 'team_bot_name_notes_take') { const n = db.notes || []; db.notes = []; return json(n) }
    if (fn === 'team_bot_name_note_add') { (db.notes ||= []).push(body.p_note); return json(null) }
    throw new Error('unexpected ' + url)
  }
})

const { handle, refreshBoard, sweep, confirmDeal, postNameNotes } = await import('../src/deals.js')
const post = (id, text) => ({ kind: 'post', id, text, at: Date.now() })
const discordCalls = () => calls.filter(c => c[1].startsWith('https://discord.test'))

test('new post → one #wins message; the same post again → nothing', async () => {
  await handle(post('M1', 'SOLD $1,440 AP MOO FE IMM'), '+15125550111', 'Roos')
  const wins = discordCalls().filter(c => c[1].endsWith('/1/w') && c[0] === 'POST')
  assert.equal(wins.length, 1)
  assert.match(wins[0][2].content, /^🎉 Roos S\. · Mutual of Omaha · \$1,440 AP · drafts [A-Z][a-z]{2} \d{1,2}$/)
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
  assert.ok(calls.some(c => c[0] === 'PATCH' && c[1].endsWith(`/1/w/messages/${msgId}`) && /\$1,200 AP/.test(c[2].content)))
  await handle({ kind: 'delete', id: 'M2', at: Date.now() }, '+1', 'Roos')
  assert.ok(calls.some(c => c[0] === 'DELETE' && c[1].endsWith(`/1/w/messages/${msgId}`)))
})

test('chatter never reaches Ohvara or Discord', async () => {
  await handle(post('M3', 'good morning team, who wants lunch $20'), '+1', 'Roos')
  assert.equal(calls.length, 0)
})

test('leaderboard: posted once, then edited in place', async () => {
  await refreshBoard(true)
  const first = discordCalls().filter(c => c[1].endsWith('/2/b'))
  assert.equal(first.length, 1)
  assert.equal(first[0][0], 'POST')
  assert.ok(db.state.discord_board.message_id)
  await refreshBoard(true)
  const all = discordCalls().filter(c => c[1].includes('/2/b'))
  assert.equal(all.length, 2)
  assert.equal(all[1][0], 'PATCH')
  assert.ok(all[1][1].endsWith(`/messages/${db.state.discord_board.message_id}`))
})

test('a leader names the sender → their old #wins post is re-worded, and remembered', async () => {
  await handle(post('M4', 'SOLD $900 AP Aetna FE 1/3'), '+15125550999', 'Roos 💸')
  const w = db.wins['M4#1']
  assert.equal(w.discord_name, 'Roos S.')
  db.rename = [{ ...w, name: 'Rosalind S.' }]
  await sweep()
  assert.ok(calls.some(c => c[0] === 'PATCH' && c[1].endsWith(`/1/w/messages/${w.discord_message_id}`) && /^🎉 Rosalind S\. · Aetna/.test(c[2].content)))
  assert.equal(db.wins['M4#1'].discord_name, 'Rosalind S.')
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
