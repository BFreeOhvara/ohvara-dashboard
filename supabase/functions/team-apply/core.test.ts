import { assertEquals } from 'jsr:@std/assert'
import { handle, parse, type Deps } from './core.ts'

const good = { first: 'jane', last: 'doe', email: ' Jane@Example.com ', phone: '(469) 555-0134', state: 'tx', licensed: true, years: '1-2', note: '  hi ', source: '/saint-imperial', turnstile: 'tok' }
const mk = (over: Partial<Deps> = {}) => {
  const added: unknown[] = []
  const deps: Deps = { overLimit: async () => false, add: async a => { added.push(a); return { ok: true } }, log: () => {}, ...over }
  return { deps, added }
}

Deno.test('parse cleans a good application', () => {
  const { app } = parse(good)
  assertEquals(app, { first: 'jane', last: 'doe', email: 'jane@example.com', phone: '+14695550134', state: 'TX', licensed: true, years: '1-2', note: 'hi', source: '/saint-imperial', path: null, utm: {} })
})

Deno.test('parse names the one thing to fix', () => {
  assertEquals(parse({ ...good, email: 'nope' }).error, 'That email doesn\'t look right.')
  assertEquals(parse({ ...good, phone: '555' }).error, 'Add a 10-digit US cell number.')
  assertEquals(parse({ ...good, state: 'ZZ' }).error, 'Pick your state.')
  assertEquals(parse({ ...good, licensed: 'yes' }).error, 'Are you licensed in life insurance?')
  assertEquals(parse({ ...good, years: '40' }).error, 'Pick your years in insurance.')
  assertEquals(parse({ ...good, first: ' ' }).error, 'Add your first and last name.')
})

Deno.test('Turnstile: refused without a passing token when the secret is set', async () => {
  const { deps, added } = mk({ verifyCaptcha: async t => t === 'ok' })
  assertEquals((await handle(deps, { ...good, turnstile: '' }, '1.2.3.4')).status, 400)
  assertEquals((await handle(deps, { ...good, turnstile: 'bad' }, '1.2.3.4')).status, 400)
  assertEquals((await handle(deps, { ...good, turnstile: 'ok' }, '1.2.3.4')).body, { ok: true })
  assertEquals(added.length, 1)
})

Deno.test('over a limit: same thanks, nothing saved', async () => {
  const { deps, added } = mk({ overLimit: async b => b === 'team-apply-email' })
  assertEquals((await handle(deps, good, '1.2.3.4')).body, { ok: true })
  assertEquals(added.length, 0)
})

Deno.test('P1210: path and the ad source come through, nothing else', () => {
  const { app } = parse({ ...good, path: 'team', utm: { source: ' facebook ', medium: 'paid', campaign: 'dec', content: 'v1', landing: '/leaders', evil: 'x', term: 5 } })
  assertEquals(app?.path, 'team')
  assertEquals(app?.utm, { source: 'facebook', medium: 'paid', campaign: 'dec', content: 'v1', landing: '/leaders' })
  assertEquals(parse({ ...good, path: 'boss', utm: 'x' }).app?.path, null)
  assertEquals(parse({ ...good, utm: ['a'] }).app?.utm, {})
})

Deno.test('P1211: a saved application hands back the booking link; a failure there still says thanks', async () => {
  const { deps } = mk({ bookToken: async e => (e === 'jane@example.com' ? { token: 't'.repeat(64) } : null) })
  assertEquals((await handle(deps, good, '1.2.3.4')).body, { ok: true, book: 't'.repeat(64) })
  const booked = mk({ bookToken: async () => ({ booked: true, at: '2026-12-19T20:30:00Z' }) })
  assertEquals((await handle(booked.deps, good, '1.2.3.4')).body, { ok: true, booked: '2026-12-19T20:30:00Z' })
  const broken = mk({ bookToken: async () => { throw new Error('db down') } })
  assertEquals((await handle(broken.deps, good, '1.2.3.4')).body, { ok: true })
  const limited = mk({ overLimit: async b => b === 'team-apply-ip', bookToken: async () => ({ token: 'x'.repeat(64) }) })
  assertEquals((await handle(limited.deps, good, '1.2.3.4')).body, { ok: true })
})

// ── P1225: a Team Leader's own link ──
const linked = (over: Partial<Deps> = {}) => {
  const got: unknown[] = []
  const m = mk({
    linkView: async s => (s === 'nate' ? { ok: true, name: 'Nate Hester', first: 'Nate', team: 'Saint Imperial' } : { ok: false }),
    linkApply: async (s, a, d) => { got.push([s, a.email, d]); return { ok: true, link: true, first: 'Nate' } },
    bookToken: async () => ({ token: 't'.repeat(64) }), ...over,
  })
  return { ...m, got }
}
Deno.test('P1225: whose link is it (the name, and nothing for a bad one)', async () => {
  const { deps } = linked({ verifyCaptcha: async () => false })
  assertEquals((await handle(deps, { action: 'link', link: 'Nate' }, null)).body, { ok: true, name: 'Nate Hester', first: 'Nate', team: 'Saint Imperial' })
  for (const link of ['old', '', 7, '../x', undefined]) assertEquals((await handle(deps, { action: 'link', link }, null)).body, { ok: false })
})
Deno.test('P1225: signed up with a live link: that leader gets them, no booking link comes back', async () => {
  const { deps, got, added } = linked()
  assertEquals((await handle(deps, { ...good, licensed: false, link: 'nate', course_start: '2027-01-04' }, '1.2.3.4')).body, { ok: true, invited: 'Nate' })
  assertEquals(got, [['nate', 'jane@example.com', '2027-01-04']])
  assertEquals(added.length, 0)
  await handle(deps, { ...good, link: 'nate', course_start: '2027-01-04' }, null)
  await handle(deps, { ...good, licensed: false, link: 'nate', course_start: '2027-02-31' }, null)
  assertEquals(got.slice(1), [['nate', 'jane@example.com', null], ['nate', 'jane@example.com', null]])
})
Deno.test('P1225: a bad link, or one switched off while they typed, is the normal form', async () => {
  const bad = linked()
  assertEquals((await handle(bad.deps, { ...good, link: 'old' }, null)).body, { ok: true, book: 't'.repeat(64) })
  assertEquals([bad.added.length, bad.got.length], [1, 0])
  const off = linked({ linkApply: async () => ({ ok: false, link: false }) })
  assertEquals((await handle(off.deps, { ...good, link: 'nate' }, null)).body, { ok: true, book: 't'.repeat(64) })
  assertEquals(off.added.length, 1)
})
Deno.test('P1225: the bot check and the fields still count; over the limit they are told, not thanked', async () => {
  const bot = linked({ verifyCaptcha: async () => false })
  assertEquals((await handle(bot.deps, { ...good, link: 'nate' }, null)).status, 400)
  assertEquals((await handle(linked().deps, { ...good, email: 'x', link: 'nate' }, null)).status, 400)
  const full = linked({ overLimit: async b => b === 'team-apply-link-ip' })
  assertEquals((await handle(full.deps, { ...good, link: 'nate' }, null)).status, 429)
  assertEquals([bot.got.length, full.got.length, full.added.length], [0, 0, 0])
})

// ── P1300: their page opens right there ──
Deno.test('P1300: signed up on a leader\'s link: their page opens on the screen, and only when it was made just now', async () => {
  const raw = 'a'.repeat(64), portal = 'https://portal.ohvara.com'
  const say = async (r: Record<string, unknown>, over: Partial<Deps> = {}) => (await handle(linked({ portal, linkApply: async () => ({ ok: true, link: true, first: 'Nate', ...r }), ...over }).deps, { ...good, link: 'nate' }, '1.2.3.4')).body
  assertEquals(await say({ page: 'screen', raw }), { ok: true, invited: 'Nate', go: `${portal}/path#${raw}` })
  // it's in their inbox, they have a sign-in, or their leader looks first: the same words for all three, so the form never says whether we know an email
  for (const page of ['mail', 'account', 'check']) assertEquals(await say({ page }), { ok: true, invited: 'Nate', mailed: true })
  assertEquals(await say({ page: 'screen', raw: 'x' }), { ok: true, invited: 'Nate', mailed: true })
  assertEquals(await say({ page: 'screen', raw }, { portal: undefined }), { ok: true, invited: 'Nate', mailed: true })
  assertEquals(await say({}), { ok: true, invited: 'Nate' })   // a team without pages: like before
})
Deno.test('P1300: form after form from one place: signed up, and the page only comes by email', async () => {
  const asked: unknown[] = []
  const many = linked({ overLimit: async b => b === 'team-apply-page-ip', linkApply: async (_s, _a, _d, screen) => { asked.push(screen); return { ok: true, link: true, first: 'Nate', page: 'mail' } } })
  assertEquals((await handle(many.deps, { ...good, link: 'nate' }, '1.2.3.4')).body, { ok: true, invited: 'Nate', mailed: true })
  const one = linked({ linkApply: async (_s, _a, _d, screen) => { asked.push(screen); return { ok: true, link: true, first: 'Nate' } } })
  await handle(one.deps, { ...good, link: 'nate' }, '1.2.3.4')
  assertEquals(asked, [false, true])
})
