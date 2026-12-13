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
  assertEquals(app, { first: 'jane', last: 'doe', email: 'jane@example.com', phone: '+14695550134', state: 'TX', licensed: true, years: '1-2', note: 'hi', source: '/saint-imperial' })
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
