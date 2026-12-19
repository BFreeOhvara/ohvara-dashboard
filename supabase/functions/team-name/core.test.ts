import { assertEquals } from 'jsr:@std/assert'
import { handle, handleLog, numberE164, parse, type Deps } from './core.ts'

const good = { first: 'John', last: 'Smith', number: '(512) 555-0199', turnstile: 'tok' }
const mk = (over: Partial<Deps> = {}) => {
  const saved: unknown[] = []
  const names = new Map<string, string>()
  const deps: Deps = {
    overLimit: async () => false,
    save: async (n, f, l, e) => {
      saved.push([n, f, l, e])
      if (names.has(n) && !e) return { state: 'taken' }
      names.set(n, `${f} ${l}`)
      return { state: 'saved', name: `${f} ${l}`, edit: 'c'.repeat(64) }
    },
    ...over,
  }
  return { deps, saved }
}

Deno.test('formatting variants of one number map to the same key', () => {
  for (const v of ['5125550199', '(512) 555-0199', '512.555.0199', '1 512 555 0199', '+1 (512) 555-0199', '+15125550199'])
    assertEquals(numberE164(v), '+15125550199', v)
})

Deno.test('US numbers only', () => {
  assertEquals(numberE164('+44 7700 900123'), null)
  assertEquals(numberE164('+52 1 55 1234 5678'), null)
  assertEquals(numberE164('447700900123'), null)
  assertEquals(numberE164('555'), null)
  assertEquals(numberE164('+1 112 555 0199'), null)       // not a real US area code
  assertEquals(numberE164(''), null)
})

Deno.test('parse names the one thing to fix', () => {
  assertEquals(parse({ ...good, first: '' }).error, 'Add your first name (letters only).')
  assertEquals(parse({ ...good, first: 'J0hn' }).error, 'Add your first name (letters only).')
  assertEquals(parse({ ...good, last: 'Smith!' }).error, 'Add your last name (letters only).')
  assertEquals(parse({ ...good, last: 'x'.repeat(31) }).error, 'Add your last name (letters only).')
  assertEquals(parse({ ...good, number: '12' }).error, 'Add your 10-digit WhatsApp number.')
  assertEquals(parse({ first: ' Mary-Jane ', last: 'O’Brien', number: '512 555 0199' }), { first: 'Mary-Jane', last: "O'Brien", number: '+15125550199', edit: null })
  assertEquals(parse({ first: 'José', last: 'Núñez', number: '5125550199' }).number, '+15125550199')
})

Deno.test('new number saves; same number again is "taken" and nothing is overwritten or revealed', async () => {
  const { deps, saved } = mk()
  const a = await handle(deps, good, '1.2.3.4')
  assertEquals(a, { status: 200, body: { ok: true, state: 'saved', name: 'John Smith', edit: 'c'.repeat(64) } })
  const b = await handle(deps, { ...good, first: 'Evil', last: 'Person', number: '+1 512-555-0199' }, '1.2.3.4')
  assertEquals(b, { status: 200, body: { ok: true, state: 'taken' } })
  assertEquals(JSON.stringify(b).includes('John'), false)
  assertEquals(saved.length, 2)
})

Deno.test('bot check: no token or a failed token is refused before anything is saved', async () => {
  const { deps, saved } = mk({ verifyCaptcha: async t => t === 'ok' })
  assertEquals((await handle(deps, { ...good, turnstile: '' }, null)).status, 400)
  assertEquals((await handle(deps, { ...good, turnstile: 'bad' }, null)).status, 400)
  assertEquals((await handle(deps, { ...good, turnstile: 'ok' }, null)).status, 200)
  assertEquals(saved.length, 1)
})

Deno.test('rate limits: per IP (hour, day) and per number; over → 429, not saved', async () => {
  for (const bucket of ['team-name-ip', 'team-name-ip-day', 'team-name-number']) {
    const seen: string[] = []
    const { deps, saved } = mk({ overLimit: async (b, k) => { seen.push(`${b}:${k}`); return b === bucket } })
    const r = await handle(deps, good, '9.9.9.9')
    assertEquals(r.status, 429, bucket)
    assertEquals(saved.length, 0)
    if (bucket === 'team-name-number') assertEquals(seen.at(-1), 'team-name-number:+15125550199')
  }
})

Deno.test('Edit: the code and its number go through; a junk code is dropped (plain save → "taken")', async () => {
  const { deps, saved } = mk()
  await handle(deps, good, null)
  const fix = await handle(deps, { ...good, first: 'Jon', edit: 'c'.repeat(64), edit_number: '(512) 555-0199' }, null)
  assertEquals(fix.body.state, 'saved')
  assertEquals(saved.at(-1), ['+15125550199', 'Jon', 'Smith', { code: 'c'.repeat(64), number: '+15125550199' }])
  const junk = await handle(deps, { ...good, first: 'Evil', edit: 'not-a-code', edit_number: '5125550199' }, null)
  assertEquals(junk.body.state, 'taken')
  assertEquals((saved.at(-1) as unknown[])[3], null)
})

Deno.test('P1209 failure log: stored without a token, numbers masked, fields clipped, rate-limited, never saves a name', async () => {
  const logs: unknown[] = []
  const { deps, saved } = mk({ logError: async (...a) => { logs.push(a) } })
  const r = await handleLog(deps, { log: { step: 'save:network', error: 'Load failed for (860) 555-0101', ua: 'x'.repeat(500) } }, '1.2.3.4', 'Datacamp Limited')
  assertEquals(r, { status: 200, body: { ok: true } })
  assertEquals(logs, [['save:network', 'Load failed for #', 'x'.repeat(300), 'Datacamp Limited']])
  assertEquals(saved.length, 0)
  await handleLog(deps, { log: { step: '<script>', error: 1 } }, null, '')
  assertEquals(logs[1], ['script', '', '', ''])
  const limited = mk({ overLimit: async () => true, logError: async (...a) => { logs.push(a) } })
  assertEquals((await handleLog(limited.deps, { log: { step: 'x' } }, '1.2.3.4', '')).status, 200)
  assertEquals(logs.length, 2)
})
