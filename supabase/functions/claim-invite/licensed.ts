// P1278: "Are you licensed to sell life insurance?" on every agent invite and team link, and for a signed-in account that has no portal yet.
//
// The page sends the answer; what it opens is decided in the database (licensed_answer, licensed_join, licensed_place, licensed_book). Nobody who was
// asked is an agent before a yes, and "Not yet" is never an agent.
//
//   On an invite or a team link, signed in (claim_oauth): answerInvite, below. Without an answer it changes nothing and says what's missing.
//   Without an invite, signed in: handleAccount, below.
//     answer { licensed, full_name?, phone?, terms? }  from portal.ohvara.com/recruit: never asked yet, or "I'm licensed" on the short page
//     book { state, last? }                            the short page's call: → { book }, the private link its calendar talks to (recruit-call)

export type Result = { status: number; body: Record<string, unknown> }
export type Person = { role: string; asked: boolean; portal: boolean; full_name: string | null; phone: string | null; terms: boolean }
// An invite, or a team link: who it's from, and what using it does.
export type Came = {
  team_id: string | null; by: string | null; invite_id: string | null; link_id: string | null
  phone?: string | null                     // the phone a text invite went to: it's theirs
  take(): Promise<boolean>                  // one person per invite. A team link always works
  back(): Promise<void>                     // our trouble, not theirs: it works again
  join(): Promise<void>                     // what an agent gets from it: the team, an upline, a text invite's phone
}
export type LicensedDeps = {
  user(jwt: string): Promise<{ id: string } | null>
  person(userId: string): Promise<Person | null>
  // deno-lint-ignore no-explicit-any
  rpc(fn: string, args: Record<string, unknown>): Promise<any>
  over(bucket: string, key: string | null, max: number): Promise<boolean>
  log(msg: string): void
}

export const MSG = {
  licensed: 'Tell us if you’re licensed.',
  again: 'Sign in again to finish joining.',
  portal: 'You already have your portal, so the invite wasn’t used.',
  gone: 'This invite link is invalid, expired, or already used.',
  other: 'This account can’t take this invite. Use your email and a password instead.',
  agent: 'This account is an agent already. Not licensed yet? Open your portal and tell us in Settings.',
  tooMany: 'Too many tries. Try again in an hour.',
  field: 'Unknown field',
}
const no = (error: string, code?: string, status = 400): Result => ({ status, body: { error, ...(code ? { code } : null) } })
const yes = (body: Record<string, unknown>): Result => ({ status: 200, body: { ok: true, ...body } })
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const whole = (n: string | null) => { const s = String(n ?? '').trim(); return !!s && !s.includes('@') && s !== 'New user' && s.split(/\s+/).length >= 2 }

// What a page sent. null = it didn't ask (it was open before the question). undefined = not an answer: refused.
export const saidIn = (v: unknown): boolean | null | undefined => (typeof v === 'boolean' ? v : v == null ? null : undefined)

// The sign-up form of an invite or a link: what handle_new_user reads. All six every time, so nothing of an earlier try with this email stays.
// asked null = we couldn't read the switch. It goes on like before the question, except for someone who said "Not yet" (null = stop).
export function forNew(asked: boolean | null, said: boolean | null, from: Pick<Came, 'team_id' | 'by' | 'invite_id' | 'link_id'>) {
  if (asked === null) return said === false ? null : { row: {}, recruit: false, ask: false }
  const ask = asked || said === false
  return {
    ask, recruit: ask && said !== true,
    row: { asked: ask, licensed: ask ? said : null, team_id: ask ? from.team_id : null, invited_by: ask ? from.by : null, invite_id: ask ? from.invite_id : null, link_id: ask ? from.link_id : null },
  }
}
// After the form made the account. Best effort, like the rest of a sign-up: an agent is on the list the next time a leader opens it, and somebody who isn't
// licensed is placed when they open their page (recruit_home).
export async function settle(d: Pick<LicensedDeps, 'rpc' | 'log'>, userId: string, said: boolean | null) {
  if (said === null) return
  try { await d.rpc(said ? 'licensed_joined' : 'licensed_place', { p_user: userId }) } catch (e) { d.log(`settle: ${e instanceof Error ? e.message : 'error'}`) }
}

// A signed-in account with no portal takes this invite: the question first, then what's missing, then everything in one go.
export async function answerInvite(d: LicensedDeps, userId: string, came: Came, body: Record<string, unknown>): Promise<Result> {
  const p = await d.person(userId)
  if (!p) return no(MSG.again, undefined, 401)
  if (p.portal) return no(MSG.portal, 'portal')
  if (p.role !== 'recruit' || !p.asked) return no(MSG.other)
  if ('role' in body) return no(MSG.field)
  const said = saidIn(body.licensed)
  if (said === undefined) return no(MSG.licensed, 'licensed')
  const need = { need_name: !whole(p.full_name) && !whole(text(body.full_name, 120)), need_phone: !p.phone && !came.phone && !text(body.phone, 40), need_terms: !p.terms && !text(body.terms, 20) }
  if (said === null) return yes({ ask: true, ...need })
  if (need.need_name || need.need_phone || need.need_terms) return yes(need)
  if (!(await came.take())) return no(MSG.gone, 'gone')
  try {
    await d.rpc('licensed_from', { p_user: userId, p_team: came.team_id, p_by: came.by, p_invite: came.invite_id, p_link: came.link_id })
    const r = await d.rpc('licensed_answer', { p_user: userId, p_licensed: said, p_how: came.link_id ? 'link' : 'invite', p_name: text(body.full_name, 120), p_phone: came.phone ?? text(body.phone, 40), p_terms: text(body.terms, 20) })
    if (r?.role !== 'agent') return yes({ role: 'recruit', at: (await d.rpc('licensed_place', { p_user: userId }))?.at })
  } catch (e) { await came.back(); throw e }
  // An agent from here on. The team is what the invite gives; trouble with it is for us to see, like on the form.
  try { await came.join(); await d.rpc('licensed_joined', { p_user: userId }) } catch (e) { d.log(`join: ${e instanceof Error ? e.message : 'error'}`) }
  return yes({ role: 'agent' })
}

export async function handleAccount(d: LicensedDeps, action: string, body: Record<string, unknown>, jwt: string): Promise<Result> {
  const me = jwt ? await d.user(jwt) : null
  if (!me) return no('Sign in again', 'sign_in_again', 401)
  if (await d.over('licensed-user', me.id, 40)) return no(MSG.tooMany, 'limit', 429)
  if ('role' in body) return no(MSG.field)   // the server decides the role, here too
  if (action === 'book') return yes({ book: (await d.rpc('licensed_book', { p_user: me.id, p_state: String(body.state ?? '').slice(0, 2), p_last: text(body.last, 60) }))?.book })
  const said = saidIn(body.licensed)
  if (typeof said !== 'boolean') return no(MSG.licensed, 'licensed')
  const r = await d.rpc('licensed_answer', { p_user: me.id, p_licensed: said, p_how: 'page', p_name: text(body.full_name, 120), p_phone: text(body.phone, 40), p_terms: text(body.terms, 20) })
  if (r?.role === 'agent') {
    // onto the team whose invite they used, if there is one
    try { if (!r.already) await d.rpc('licensed_join', { p_user: me.id }) } catch (e) { d.log(`join: ${e instanceof Error ? e.message : 'error'}`) }
    return yes({ role: 'agent' })
  }
  return yes({ role: 'recruit', at: (await d.rpc('licensed_place', { p_user: me.id }))?.at })
}
