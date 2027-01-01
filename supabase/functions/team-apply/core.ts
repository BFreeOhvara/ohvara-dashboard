// team-apply rules (P1164). Pure: the database, Turnstile and the rate limit come in through Deps.
export type App = {
  first: string; last: string; email: string; phone: string; state: string
  licensed: boolean; years: string; note: string | null; source: string | null
  path: Path | null; utm: Record<string, string>   // P1210: what they picked, and where they came from (ads)
}
export type Path = 'licensed' | 'getting_licensed' | 'team'
export const PATHS = new Set<Path>(['licensed', 'getting_licensed', 'team'])
export const UTM_KEYS = ['source', 'medium', 'campaign', 'content', 'term', 'landing', 'referrer'] as const
export type Deps = {
  verifyCaptcha?: (token: string, ip: string | null) => Promise<boolean> // set only when TURNSTILE_SECRET is
  overLimit: (bucket: string, key: string | null, max: number, seconds: number) => Promise<boolean>
  add: (a: App) => Promise<{ ok: boolean; again?: boolean }>
  // P1211: their private link to book the recruitment call (migration 351). booked = they already have one.
  bookToken?: (email: string) => Promise<{ token?: string; booked?: boolean; at?: string } | null>
  // P1225: a Team Leader's own link (saintimperialgroup.com/join/nate, migration 357). null / link: false = not a live link.
  linkView?: (slug: string) => Promise<{ ok: boolean; name?: string; first?: string; team?: string }>
  // P1300: page = screen (raw opens it right here) · mail (it's on its way) · account (they have a sign-in) · check (their leader looks first) · none
  linkApply?: (slug: string, a: App, courseStart: string | null, screen: boolean) => Promise<{ ok: boolean; link?: boolean; first?: string; page?: string; raw?: string }>
  portal?: string
  log: (m: string) => void
}
export const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '))
export const YEARS = new Set(['new', 'lt1', '1-2', '3-5', '6-10', '10+'])
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '')

export function phoneE164(v: unknown): string | null {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null
}

// The form's fields → a clean application, or the one thing to fix.
export function parse(b: Record<string, unknown>): { app?: App; error?: string } {
  const first = str(b.first, 60), last = str(b.last, 60), email = str(b.email, 254).toLowerCase()
  const phone = phoneE164(b.phone), state = str(b.state, 2).toUpperCase(), years = str(b.years, 5)
  if (!first || !last) return { error: 'Add your first and last name.' }
  if (!EMAIL_RE.test(email)) return { error: 'That email doesn\'t look right.' }
  if (!phone) return { error: 'Add a 10-digit US cell number.' }
  if (!STATES.has(state)) return { error: 'Pick your state.' }
  if (typeof b.licensed !== 'boolean') return { error: 'Are you licensed in life insurance?' }
  if (!YEARS.has(years)) return { error: 'Pick your years in insurance.' }
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) || null : null
  const source = str(b.source, 300) || null
  const path = typeof b.path === 'string' && PATHS.has(b.path as Path) ? b.path as Path : null
  return { app: { first, last, email, phone, state, licensed: b.licensed, years, note, source, path, utm: utmOf(b.utm) } }
}

// P1210: utm_source / medium / campaign / content / term, the landing page and the referrer, as short strings only.
export function utmOf(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const k of UTM_KEYS) {
    const x = str((v as Record<string, unknown>)[k], 200)
    if (x) out[k] = x
  }
  return out
}

// P1225: /join/<slug>, and the day an unlicensed recruit starts the course (a real day, or nothing).
export const slugOf = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : ''
  return s.length >= 2 && s.length <= 60 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) ? s : null
}
export const dayOf = (v: unknown): string | null => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === v ? v : null
}

export async function handle(deps: Deps, body: Record<string, unknown>, ip: string | null) {
  // P1225: the page opened on a leader's link: whose is it? Name only; not a live link → the page shows the normal form.
  if (body.action === 'link') {
    const slug = slugOf(body.link)
    if (!slug || !deps.linkView || await deps.overLimit('team-apply-link', ip, 200, 3600)) return { status: 200, body: { ok: false } }
    const v = await deps.linkView(slug)
    return { status: 200, body: v.ok ? { ok: true, name: v.name, first: v.first, team: v.team } : { ok: false } }
  }
  // Honeypot-free: Turnstile is the bot check. Bots that get past it hit the limits below and get the same "thanks".
  if (deps.verifyCaptcha) {
    const t = typeof body.turnstile === 'string' ? body.turnstile : ''
    if (!t || !(await deps.verifyCaptcha(t, ip))) return { status: 400, body: { error: 'The quick check didn\'t go through. Try again.' } }
  }
  const { app, error } = parse(body)
  if (!app) return { status: 400, body: { error } }
  // P1225: from a leader's link → straight onto their list, no call to book. People signing up together share one wifi, so
  // the limit is higher, and over it they're told (nobody is sent away thinking they're in). Link off or old → on we go,
  // as the normal form: saved, then pick a call time.
  const slug = slugOf(body.link)
  if (slug && deps.linkApply && (await deps.linkView?.(slug))?.ok) {
    if (await deps.overLimit('team-apply-link-ip', ip, 40, 3600) || await deps.overLimit('team-apply-link-slug', slug, 100, 86400)) {
      return { status: 429, body: { error: 'Too many sign-ups at once. Wait a few minutes and try again.' } }
    }
    // P1300: their page opens right here. Somebody filling in form after form doesn't get page after page on the screen: from the
    // same place, ten an hour. After that (a room full of people signing up together) each one's page comes by email.
    const screen = !(await deps.overLimit('team-apply-page-ip', ip, 10, 3600))
    const r = await deps.linkApply(slug, app, app.licensed ? null : dayOf(body.course_start), screen)
    // What's on the screen never says whether we knew that email: only a page that was made just now opens, and everybody else reads the same line.
    if (r.ok) return { status: 200, body: { ok: true, invited: r.first ?? true, ...(r.page === 'screen' && /^[0-9a-f]{64}$/.test(r.raw ?? '') && deps.portal ? { go: `${deps.portal}/path#${r.raw}` } : r.page ? { mailed: true } : null) } }
  }
  if (await deps.overLimit('team-apply-ip', ip, 5, 3600)) return { status: 200, body: { ok: true } }
  if (await deps.overLimit('team-apply-email', app.email, 3, 86400)) return { status: 200, body: { ok: true } }
  const r = await deps.add(app)
  if (!r.ok) return { status: 200, body: { ok: false } }
  // P1211: next, the site asks them to pick a time. A failure here never loses the application: they land in
  // Recruiting as "Needs a time" and the site just says thanks.
  let book: { token?: string; booked?: boolean; at?: string } | null = null
  if (deps.bookToken) {
    try { book = await deps.bookToken(app.email) } catch (e) { deps.log(`book token: ${e instanceof Error ? e.message : String(e)}`) }
  }
  if (book?.token) return { status: 200, body: { ok: true, book: book.token } }
  if (book?.booked) return { status: 200, body: { ok: true, booked: book.at ?? true } }
  return { status: 200, body: { ok: true } }
}
