import { assertEquals } from 'jsr:@std/assert'
import { handle, numberE164, parse, type Deps } from './core.ts'

const good = { first: 'John', last: 'Smith', number: '(512) 555-0199', turnstile: 'tok' }
const mk = (over: Partial<Deps> = {}) => {
  const saved: unknown[] = []
  const names = new Map<string, string>()
  const deps: Deps = {
    overLimit: async () => false,
    save: async (n, f, l) => {
      saved.push([n, f, l])
      if (names.has(n)) return { state: 'taken' }
      names.set(n, `${f} ${l}`)
      return { state: 'saved', name: `${f} ${l}` }
    },
    ...over,
  }
  return { deps, saved }
}

Deno.test('formatting variants of one number map to the same key', () => {
  for (const v of ['5125550199', '(512) 555-0199', '512.555.0199', '1 512 555 0199', '+1 (512) 555-0199', '+15125550199', '001 512 555 0199'])
    assertEquals(numberE164(v), '+15125550199', v)
})

Deno.test('other countries need the + and country code', () => {
  assertEquals(numberE164('+44 7700 900123'), '+447700900123')
  assertEquals(numberE164('+52 1 55 1234 5678'), '+5215512345678')
  assertEquals(numberE164('447700900123'), null)          // no + → read as US, and it isn't one
  assertEquals(numberE164('555'), null)
  assertEquals(numberE164('+1 112 555 0199'), null)       // not a real US area code
  assertEquals(numberE164(''), null)
})

Deno.test('parse names the one thing to fix', () => {
  assertEquals(parse({ ...good, first: '' }).error, 'Add your first name (letters only).')
  assertEquals(parse({ ...good, first: 'J0hn' }).error, 'Add your first name (letters only).')
  assertEquals(parse({ ...good, last: 'Smith!' }).error, 'Add your last name (letters only).')
  assertEquals(parse({ ...good, last: 'x'.repeat(31) }).error, 'Add your last name (letters only).')
  assertEquals(parse({ ...good, number: '12' }).error, 'Add the WhatsApp number you post deals from.')
  assertEquals(parse({ first: ' Mary-Jane ', last: 'O’Brien', number: '+447700900123' }), { first: 'Mary-Jane', last: "O'Brien", number: '+447700900123' })
  assertEquals(parse({ first: 'José', last: 'Núñez', number: '5125550199' }).number, '+15125550199')
})

Deno.test('new number saves; same number again is "taken" and nothing is overwritten or revealed', async () => {
  const { deps, saved } = mk()
  const a = await handle(deps, good, '1.2.3.4')
  assertEquals(a, { status: 200, body: { ok: true, state: 'saved', name: 'John Smith' } })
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
