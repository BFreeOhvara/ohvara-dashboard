// team-name rules (P1196). Pure: the database, Turnstile and the rate limit come in through Deps.
export type Deps = {
  verifyCaptcha?: (token: string, ip: string | null) => Promise<boolean> // set only when TURNSTILE_SECRET is
  overLimit: (bucket: string, key: string | null, max: number, seconds: number) => Promise<boolean>
  save: (number: string, first: string, last: string) => Promise<{ state: 'saved' | 'taken'; name?: string }>
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max + 1) : '')
// Letters (any language), spaces, ' - . only; at least one letter; 30 at most (same rule as the database).
const NAME_RE = /^(?=.*\p{L})[\p{L}\p{M}' .\-’]{1,30}$/u

// The WhatsApp number as +E.164, the way the deal bot keys senders. No + → a US number (10 digits, or 11 with the 1).
// With + (or 00) → any country, 8 to 15 digits.
export function numberE164(v: unknown): string | null {
  const s = String(v ?? '').trim()
  let d = s.replace(/\D/g, '')
  if (/^(\+|00)/.test(s)) {
    if (s.startsWith('00')) d = d.slice(2)
    if (d.startsWith('1')) return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+${d}` : null
    return /^[2-9]\d{7,14}$/.test(d) ? `+${d}` : null
  }
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null
}

export function parse(b: Record<string, unknown>): { first?: string; last?: string; number?: string; error?: string } {
  const first = str(b.first, 30).replace(/’/g, "'"), last = str(b.last, 30).replace(/’/g, "'")
  if (!first || !NAME_RE.test(first)) return { error: 'Add your first name (letters only).' }
  if (!last || !NAME_RE.test(last)) return { error: 'Add your last name (letters only).' }
  const number = numberE164(b.number)
  if (!number) return { error: 'Add the WhatsApp number you post deals from.' }
  return { first, last, number }
}

const TOO_MANY = { status: 429, body: { error: 'Too many tries. Wait an hour and try again, or message a team leader.' } }

export async function handle(deps: Deps, body: Record<string, unknown>, ip: string | null) {
  if (deps.verifyCaptcha) {
    const t = typeof body.turnstile === 'string' ? body.turnstile : ''
    if (!t || !(await deps.verifyCaptcha(t, ip))) return { status: 400, body: { error: 'The quick check didn\'t go through. Try again.' } }
  }
  const { first, last, number, error } = parse(body)
  if (!number) return { status: 400, body: { error } }
  // A person types their name once; a few retries are fine. Guessing numbers isn't.
  if (await deps.overLimit('team-name-ip', ip, 6, 3600)) return TOO_MANY
  if (await deps.overLimit('team-name-ip-day', ip, 20, 86400)) return TOO_MANY
  if (await deps.overLimit('team-name-number', number, 4, 86400)) return TOO_MANY
  const r = await deps.save(number, first!, last!)
  // 'taken' says only that: never the name already on the number.
  return r.state === 'saved' ? { status: 200, body: { ok: true, state: 'saved', name: r.name } } : { status: 200, body: { ok: true, state: 'taken' } }
}
