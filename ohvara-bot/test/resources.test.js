// P1226: #📎-leader-resources — who can see it, the approved texts, the job (list → go → edit → add) and /resource.
import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.SUPABASE_URL = 'https://db.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'; process.env.DISCORD_GUILD_ID = 'g'
let state = {}
globalThis.fetch = async (url, o) => {
  const a = JSON.parse(o.body)
  if (/team_bot_state_get/.test(url)) return new Response(JSON.stringify(state[a.p_key] ?? null))
  if (/team_bot_state_put/.test(url)) { state[a.p_key] = JSON.parse(JSON.stringify(a.p_value)); return new Response('') }
  throw new Error('unexpected ' + url)
}
const { overwritesFor, render, indexText, problem, firstPosts, resourcesTick, resourcePosts, editResource } = await import('../src/resources.js')
const { P, effective, has } = await import('../src/roles.js')
const { readPostRules } = await import('../src/parse.js')
const K = 'p1226_resources'

const roles = [
  { id: 'g', name: '@everyone', permissions: '2222085186637377' }, { id: 'L', name: 'Leader', permissions: '289546242' },
  { id: 'A', name: 'Admin', permissions: '0' }, { id: 'S', name: 'Senior Agent', permissions: '1099780063232' },
  { id: 'a', name: 'Agent', permissions: '0' }, { id: 'n', name: 'New Agent', permissions: '0' }, { id: 'u', name: 'Unlicensed', permissions: '0' },
]

test('only Leader and Admin see it; nobody types or deletes', () => {
  const overwrites = overwritesFor('g', ['L', 'A'])
  for (const r of roles) {
    const b = effective({ roles, guildId: 'g', roleIds: r.id === 'g' ? [] : [r.id], overwrites })
    assert.equal(has(b, P.VIEW), ['L', 'A'].includes(r.id), r.name)
    assert.ok(!has(b, P.SEND) && !has(b, P.MANAGE_MESSAGES), r.name)
  }
  assert.ok(has(effective({ roles, guildId: 'g', roleIds: ['L', 'a', 'S'], overwrites }), P.VIEW), 'a Leader with other roles still sees it')
})

test('every approved text fits, has no private names, and the index fits', async () => {
  const posts = await firstPosts()
  for (const p of posts) {
    assert.equal(problem(p, { invite: 'https://discord.gg/abcdefgh' }), null, p.key)
    assert.doesNotMatch(render(p), /brayden|jordan|webhook|password/i, p.key)
  }
  assert.ok(indexText(posts, () => 'https://discord.com/channels/1582193463653441590/1582193463653441590/1582193463653441590').length < 2000)
})

test('the example deal is read right by our own deal bot', async () => {
  const deal = (await firstPosts()).find(p => p.key === 'deal').text
  const ex = deal.split('Example:\n')[1].split('\n\n')[0]
  assert.deepEqual(readPostRules(ex, { postedAt: Date.parse('2026-12-21T18:00:00Z') }), { status: 'approved', deals: [{ carrier: 'Mutual of Omaha', ap: 1440, draft: '2027-01-03' }] })
})

test('bad texts are refused', () => {
  const p = text => ({ key: 'x', title: 'T', when: 'W', text })
  assert.match(problem(p('a ``` b')), /```/)
  assert.match(problem(p('https://discord.com/api/webhooks/1/abc')), /private bot link/)
  assert.match(problem(p('password: hunter2')), /password/)
  assert.match(problem(p('x'.repeat(2001))), /Too long/)
  assert.match(problem(p('  ')), /empty/)
})

function fakeDiscord() {
  const d = { calls: [], msgs: [], pins: [], channels: [{ id: 'lc', name: '🤴-leaders-chat', type: 0, parent_id: 'cat', position: 11, permission_overwrites: [] }, { id: 'w', name: '👋-welcome', type: 0, position: 0, permission_overwrites: [] }], invites: [] }
  let n = 100
  const go = method => async (route, o = {}) => {
    if (method !== 'get') d.calls.push(`${method} ${route}`)
    if (route === '/guilds/g/channels') {
      if (method === 'get') return d.channels
      const c = { id: 'res', ...o.body }; d.channels.push(c); return c
    }
    if (route === '/guilds/g/roles') return roles
    if (route === '/guilds/g/invites') return d.invites
    if (route === '/channels/w/invites') { const i = { code: 'NEW', max_age: 0, max_uses: 0, temporary: false, channel: { name: '👋-welcome' } }; d.invites.push(i); return i }
    if (route === '/channels/res/pins') return d.pins
    if (method === 'put' && route.startsWith('/channels/res/pins/')) return void d.pins.push({ id: route.split('/').pop() })
    if (route === '/channels/res/messages' && method === 'post') { const m = { id: String(n++), type: 0, content: o.body.content, attachments: (o.files || []).map(f => ({ filename: f.name, size: f.data.length })) }; d.msgs.push(m); return m }
    if (route === '/channels/res/messages') return [...d.msgs].reverse()
    const m = d.msgs.find(x => route === `/channels/res/messages/${x.id}`)
    if (m && method === 'patch') { m.content = o.body.content; return m }
    throw new Error(`unexpected ${method} ${route}`)
  }
  d.client = { isReady: () => true, rest: { get: go('get'), post: go('post'), patch: go('patch'), put: go('put') } }
  return d
}

test('looks first, then on go: channel, index on top and pinned, posts in order, clips attached; then quiet; then edits', async () => {
  state = {}
  const d = fakeDiscord()
  await resourcesTick(d.client)
  assert.deepEqual(d.calls, [], 'nothing changes before go')
  assert.equal(state[K].posts.length, 10)
  state[K].go = true
  await resourcesTick(d.client)
  assert.equal(state[K].error, undefined)
  assert.equal(d.msgs.length, 11)
  assert.deepEqual(d.pins, [{ id: d.msgs[0].id }])
  for (const [i, p] of state[K].posts.entries()) assert.ok(d.msgs[0].content.includes(`[${p.title}](https://discord.com/channels/g/res/${d.msgs[i + 1].id})`), p.key)
  assert.deepEqual(d.msgs[8].attachments.map(a => a.filename), ['clip1-zero-to-3m.mp4', 'clip2-no-man-drowning.mp4', 'clip5-why-roos-joined.mp4'])
  assert.ok(d.msgs[8].attachments.every(a => a.size < 9e6) && d.msgs[8].attachments.reduce((n, a) => n + a.size, 0) < 24e6)
  assert.match(d.msgs[9].content, /discord\.gg\/NEW/)
  assert.deepEqual(state[K].check.who.filter(w => w.sees).map(w => w.role), ['Leader', 'Admin'])
  assert.ok(state[K].check.who.every(w => !w.types && !w.deletes))

  d.calls.length = 0
  await resourcesTick(d.client)
  assert.deepEqual(d.calls, [], 'nothing to do = no calls')

  // a Leader edits one
  assert.ok((await resourcePosts()).find(p => p.key === 'discord').text.includes('https://discord.gg/NEW'))
  const r = await editResource(d.client, 'whatsapp', 'New words', 'Nate')
  assert.equal(r.title, 'Just added to WhatsApp')
  assert.match(d.msgs[2].content, /```\nNew words\n```/)
  assert.equal(state[K].history[0].by, 'Nate')
  assert.ok((await editResource(d.client, 'whatsapp', 'New words', 'Nate')).same)
  assert.match((await editResource(d.client, 'whatsapp', 'x'.repeat(1999), 'Nate')).error, /Too long/)
  d.calls.length = 0
  await resourcesTick(d.client)
  assert.deepEqual(d.calls, [], 'the edit sticks')

  // P1225 adds one later: it goes up, and the index gets its link in the listed order
  state[K].posts.splice(1, 0, { key: 'met', title: 'Already met in person', when: 'W', text: 'link' })
  await resourcesTick(d.client)
  assert.equal(d.msgs.length, 12)
  const idx = d.msgs[0].content
  assert.ok(idx.indexOf('Already met') > idx.indexOf('New recruit') && idx.indexOf('Already met') < idx.indexOf('Just added'))
})

test('a failure pauses it', async () => {
  state = { [K]: { list: {}, go: true } }
  const d = fakeDiscord(); d.channels = []
  await resourcesTick(d.client)
  assert.equal(state[K].paused, true)
  assert.match(state[K].error, /leaders-chat/)
})
