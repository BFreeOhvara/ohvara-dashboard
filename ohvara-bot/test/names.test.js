// P1192 — agents send the bot their name. Parser, replies, limits, and the chat flow with Ohvara faked (a small stand-in
// for team_wa_self_name: saved once against the sender's number, then locked).
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readName, nameReply, makeLimiter, isDirectChat, senderKey, NAME_LINK } from '../src/pure.js'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'

test('reads a first and last name', () => {
  const ok = {
    'My name is John Smith': 'John Smith', 'john smith': 'John Smith', "Hi, I'm John Smith!": 'John Smith',
    'my name is   JOHN   SMITH.': 'John Smith', "JOHN O'NEIL": "John O'Neil", 'mary-kate van dyke': 'Mary-Kate Van Dyke',
    'My name is Jose Ramírez 🔥': 'Jose Ramírez', 'name: Ana Li': 'Ana Li', 'This is DeShawn Carter': 'DeShawn Carter',
    'Good morning, my name is Roos Smith': 'Roos Smith',
  }
  for (const [t, want] of Object.entries(ok)) assert.deepEqual(readName(t), { name: want }, t)
  for (const t of ['My name is ', 'John', 'thank you', 'ok cool', 'Johnny 💰', '$1200 AP ethos 1/3', 'J Smith',
    "Hey it's John Smith from the team today", 'My name is not sure', '', 'Thanks so much', 'got it', 'John Sm1th'])
    assert.deepEqual(readName(t), { unclear: true }, t)
})

test('replies', () => {
  assert.equal(nameReply({ state: 'saved', name: 'John Smith' }), 'Got it, John Smith ✅ Your deals will show under this name.')
  assert.equal(nameReply({ state: 'locked', name: 'John Smith' }), 'Your name is already set as John Smith. Ask a leader to change it.')
  assert.match(nameReply({ state: 'unnamed' }), /first and last name/)
  assert.equal(nameReply({ state: 'same', name: 'John Smith' }), null)
  assert.equal(nameReply({ state: 'named', name: 'John Smith' }), null)
  assert.match(nameReply({ state: 'saved', name: 'Johnny Smith', agent_name: 'John Smith' }), /show as John Smith/)
  assert.equal(NAME_LINK, 'https://wa.me/17755999847?text=My%20name%20is%20')
})

test('limits', () => {
  const l = makeLimiter({ perChat: 3, chatWindow: 3600e3, perMinute: 2, perDay: 300, gaps: { unnamed: 6 * 3600e3 } })
  const t = 1e12
  assert.equal(l.ok('a', 'unnamed', t), true)
  assert.equal(l.ok('a', 'unnamed', t + 60e3), false, 'the ask-for-name reply at most once per 6 h')
  assert.equal(l.ok('a', 'saved', t + 61e3), true)
  assert.equal(l.ok('b', 'saved', t + 62e3), true)
  assert.equal(l.ok('c', 'saved', t + 63e3), false, 'whole bot: 2 a minute here')
  assert.equal(l.ok('a', 'locked', t + 200e3), true)
  assert.equal(l.ok('a', 'locked2', t + 300e3), false, '3 per chat per hour')
  assert.equal(l.ok('a', 'locked2', t + 3700e3), true, 'next hour')
})

test('only one-to-one chats', () => {
  assert.equal(isDirectChat('15125550777@s.whatsapp.net'), true)
  assert.equal(isDirectChat('1234567890@lid'), true)
  assert.equal(isDirectChat('120363000000@g.us'), false)
  assert.equal(isDirectChat('status@broadcast'), false)
  assert.equal(isDirectChat('120363000000@newsletter'), false)
  // a chat with a hidden id still gives the real number when WhatsApp sends it
  assert.equal(senderKey({ remoteJid: '99887766@lid', senderPn: '15125550777@s.whatsapp.net' }), '+15125550777')
  assert.equal(senderKey({ remoteJid: '15125550777@s.whatsapp.net' }), '+15125550777')
})

// ── the flow ─────────────────────────────────────────────────────────────────────────────────────────────────────────
let names, calls
beforeEach(() => {
  names = {}; calls = []
  globalThis.fetch = async (url, init) => {
    const b = JSON.parse(init.body)
    calls.push(url.split('/rpc/')[1])
    if (url.endsWith('/team_wa_self_name')) {
      const cur = names[b.p_sender]
      if (!b.p_name) return new Response(JSON.stringify({ state: cur ? 'named' : 'unnamed', name: cur || null }))
      if (cur) return new Response(JSON.stringify({ state: 'locked', name: cur }))
      names[b.p_sender] = b.p_name
      return new Response(JSON.stringify({ state: 'saved', name: b.p_name }))
    }
    return new Response('null')
  }
})

test('new number sends its name → saved + one reply; again → locked; chat after → quiet', async () => {
  const { nameFromDM } = await import('../src/names.js')
  const chat = '15125550777@s.whatsapp.net'
  assert.equal(await nameFromDM('My name is John Smith', '+15125550777', 'Johnny', chat), 'Got it, John Smith ✅ Your deals will show under this name.')
  assert.equal(names['+15125550777'], 'John Smith', 'saved against the sender\'s own number')
  assert.equal(await nameFromDM('My name is Jack Black', '+15125550777', 'Johnny', chat), 'Your name is already set as John Smith. Ask a leader to change it.')
  assert.equal(names['+15125550777'], 'John Smith', 'still locked')
  assert.equal(await nameFromDM('thanks!', '+15125550777', 'Johnny', chat), null, 'chat after naming gets no reply')
  assert.equal(await nameFromDM('My name is Jack Black', '+15125550777', 'Johnny', chat), null, 'locked reply at most once an hour')
})

test('unclear text → one ask, then quiet', async () => {
  const { nameFromDM } = await import('../src/names.js')
  const chat = '15125550888@s.whatsapp.net'
  assert.match(await nameFromDM('hey', '+15125550888', null, chat), /first and last name/)
  assert.equal(await nameFromDM('what?', '+15125550888', null, chat), null)
  assert.equal(await nameFromDM('Kayla Moore', '+15125550888', null, chat), 'Got it, Kayla Moore ✅ Your deals will show under this name.')
})

test('no sender → nothing', async () => {
  const { nameFromDM } = await import('../src/names.js')
  assert.equal(await nameFromDM('My name is John Smith', null, null, 'x@lid'), null)
  assert.equal(calls.length, 0)
})
