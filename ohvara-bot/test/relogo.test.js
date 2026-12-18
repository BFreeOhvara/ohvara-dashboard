// P1201: which Discord posts get re-posted with the logo, and that the copy keeps every word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { classify, copyBody, sameAs, INVITE_PERMS } = await import('../src/relogo.js')

const ctx = { botId: 'B', appId: 'A', winsHookId: 'W' }
const hookMsg = (o = {}) => ({ id: '1', type: 0, webhook_id: 'H', author: { id: 'H', username: 'Saint Imperial', bot: true }, content: 'Welcome', embeds: [], attachments: [], ...o })

test('our old webhook posts are re-posted; people, our bot, other apps and #wins are left', () => {
  assert.equal(classify(hookMsg(), ctx), 'repost')
  assert.equal(classify({ id: '2', type: 0, author: { id: 'U' }, content: 'hi' }, ctx), 'human')
  assert.equal(classify({ id: '3', type: 0, author: { id: 'B', bot: true }, content: 'x' }, ctx), 'our bot (updates itself)')
  assert.equal(classify({ id: '3', type: 20, webhook_id: 'A', author: { id: 'B', bot: true }, content: 'x' }, ctx), 'our bot (updates itself)')
  assert.equal(classify({ id: '4', type: 0, author: { id: 'M', bot: true }, content: 'x' }, ctx), 'other app (bot user)')
  assert.equal(classify(hookMsg({ application_id: 'Z' }), ctx), 'other app')
  assert.equal(classify(hookMsg({ webhook_id: 'W' }), ctx), 'wins (brand job re-posts)')
  assert.equal(classify(hookMsg({ author: { username: 'GitHub', bot: true } }), ctx), 'other webhook')
  assert.equal(classify(hookMsg({ flags: 2 }), ctx), 'followed from another server')
  assert.equal(classify(hookMsg({ type: 6 }), ctx), 'system')
  assert.equal(classify(hookMsg({ content: '' }), ctx), 'unreadable (Message Content intent off?)')
  assert.equal(classify(hookMsg({ components: [{ type: 1, components: [{ type: 2, style: 1, custom_id: 'x' }] }] }), ctx), 'buttons (not links)')
  assert.equal(classify(hookMsg({ components: [{ type: 1, components: [{ type: 2, style: 5, url: 'https://x' }] }] }), ctx), 'repost')
  assert.equal(classify(hookMsg({ author: { username: 'GitHub', bot: true } }), { ...ctx, include: ['1'] }), 'repost')
  assert.equal(classify(hookMsg(), { ...ctx, exclude: ['1'] }), 'excluded')
})

test('the copy: same words and embeds, logo, no pings, no notification', () => {
  const m = hookMsg({ content: '**Rules**\n1. Be kind @everyone', flags: 4, embeds: [{ type: 'rich', title: 'T', image: { url: 'u', proxy_url: 'p', width: 1 } }, { type: 'link', url: 'https://x' }] })
  const b = copyBody(m)
  assert.equal(b.content, m.content)
  assert.deepEqual(b.embeds, [{ title: 'T', image: { url: 'u' } }])
  assert.equal(b.username, 'Saint Imperial')
  assert.equal(b.avatar_url, 'https://saintimperialgroup.com/brand/sig-avatar.png?v=p1201')
  assert.deepEqual(b.allowed_mentions, { parse: [] })
  assert.equal(b.flags, 4096 | 4)
  assert.equal(sameAs(m, { content: m.content, embeds: b.embeds, attachments: [] }), true)
  assert.equal(sameAs(m, { content: m.content + '!', embeds: b.embeds }), false)
})

test('the invite asks for what the job needs', () => {
  for (const bit of [5n, 10n, 11n, 13n, 16n, 28n, 29n, 51n]) assert.ok(INVITE_PERMS & (1n << bit), `bit ${bit}`)
  assert.equal(INVITE_PERMS & 8n, 0n, 'not Administrator')
})
