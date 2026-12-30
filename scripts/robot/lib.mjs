// P1248: the robot tester's core. It runs on the test copy only (P1259), never on live. It makes its own people on the copy's CC Test
// Agency, signs them in with one-time links, opens the portal in a window that refuses every save not on a list, and takes everything it
// made away again.
// Hard rules: one window at a time; nothing leaves the copy; never print, save or photograph a key, a link or a session.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { COPY, change, keys, onlyOnCopy, q } from '../copy/db.mjs'
import { signIn as copySignIn } from '../copy/load.mjs'
import { TEAM } from '../copy/people.mjs'
import { free, turn as copyTurn } from '../copy/turn.mjs'
import { HOME, address, crashKey, crashWords, plain, scrub } from './words.mjs'

export * from './words.mjs'
export { TEAM }                                                     // CC Test Agency
export const TEST_AGENT = '3f2b2df7-40b1-4921-80e2-09981c819642'    // leads the team; signs for team changes
const EMAIL = /^robot\.([a-z]{6})\.([a-z]{2,20})@notices\.ohvara\.com$/   // dots: a dash would look like an agent's payment address
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const RUNS = join(ROOT, '.robot')

// ── settings ── the copy, always. The keys are asked for when it starts and never written down. Pointed anywhere else, it stops here.
const { url: URL_, anon: ANON, service: KEY } = await keys()
onlyOnCopy('The robot tester', process.env.ROBOT_URL || URL_, ANON, KEY)
const COPY_PORTAL = join(ROOT, 'dist-copy')   // the portal built to talk to the copy: npm run copy -- portal
const DB_HOST = new URL(URL_).host
const SESSION_KEY = `sb-${DB_HOST.split('.')[0]}-auth-token`
const still = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
export const db = createClient(URL_, KEY, still)
export const sql = change   // for a job that has to set something up or read it back; the copy only

// An answer the copy never gave, because it was too busy or the line dropped. That's no bug in the portal: whatever needed it is done again.
export const tired = e => /57014|time-?d? ?out|fetch failed|no answer after|terminated|ECONN|EPIPE|socket|network|(^|\D)(50[234]|52\d|54[46])(\D|$)/i.test(`${e?.code || ''} ${e?.status || ''} ${e?.message || e || ''}`)
// Reads or changes the copy's database and says what for when it fails.
export const read = async (q, what) => { const { data, error } = await q; if (error) throw Object.assign(new Error(`${what}: ${scrub(error.message)}`), { slow: tired(error) }); return data }
export const sleep = ms => new Promise(r => setTimeout(r, ms))
const letters = n => Array.from({ length: n }, () => 'bcdfghjklmnpqrstvwxz'[Math.floor(Math.random() * 20)]).join('')
const hex = len => Array.from(crypto.getRandomValues(new Uint8Array(len / 2)), b => b.toString(16).padStart(2, '0')).join('')
const cap = s => s[0].toUpperCase() + s.slice(1)

// Days are counted the way Ohvara counts them: in Central.
export const dayOf = when => new Date(when).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })   // 2026-12-26
export const inDays = (d, hour = 17) => `${dayOf(Date.now() + d * 864e5)}T${String(hour).padStart(2, '0')}:00:00.000Z`   // about noon there

// ── a run ── its word is in every email and name it makes, so what it made can always be found again
const LISTS = ['leads', 'policies', 'team_people']
export const newRun = () => ({ id: letters(6), people: [], ...Object.fromEntries(LISTS.map(k => [k, []])) })
export const emailFor = (run, as) => `robot.${run.id}.${as}@notices.ohvara.com`
export const nameFor = (run, as) => `Robot ${cap(as)} ${cap(run.id)}`
// Write down a row a job made that carries no robot's name. table: leads | policies | team_people
export function track(run, table, id) {
  if (!LISTS.includes(table)) throw new Error(`The robot doesn't track ${table}`)
  if (id && !run[table].includes(id)) run[table].push(id)
  return id
}

// ── making people ──
const AGENTS = { empty: 'member', full: 'member', leader: 'leader' }
const ROLE = { empty: 'agent', full: 'agent', leader: 'agent', recruit: 'recruit', va: 'fulfillment' }
// The copy's one test admin. It's never made or removed, only looked through; the guard refuses its saves like everyone's.
const ADMIN = { kind: 'admin', as: 'admin', id: 'c0c0c0c0-0000-4000-8000-000000000001', email: 'admin@ohvara.internal', name: 'Ada Admin' }
let n = 0
export const phone = () => `+1512555${String(100 + (n++ % 100)).padStart(4, '0')}`   // 512-555-0100 to 0199: numbers nobody has

// kinds: empty (agent, nothing in it), full (agent with leads, clients and working hours), leader (Team Leader), recruit, va, admin.
// as: a second one of a kind in the same run needs its own word (letters only), e.g. { as: 'recruitb' }.
// recruit { account: false }: only their row on the Tracker, for a job that sends the portal itself.
export async function make(run, kind, { as = kind, account = true } = {}) {
  if (kind === 'admin') return Object.defineProperty({ ...ADMIN }, 'run', { value: run })
  if (!ROLE[kind]) throw new Error(`No such kind: ${kind}`)
  if (!await calm()) throw Object.assign(new Error(SLOW), { slow: true })
  const email = emailFor(run, as), name = nameFor(run, as)
  if (!EMAIL.test(email)) throw new Error(`"${as}" must be 2 to 20 small letters`)
  const who = Object.defineProperty({ kind, as, email, name }, 'run', { value: run })
  if (kind === 'recruit') {
    who.person = track(run, 'team_people', (await read(db.from('team_people').insert({ team_id: TEAM, name, step: 'studying' }).select('id').single(), 'recruit row')).id)
    if (!account) return who
    await read(db.from('team_path').insert({ person_id: who.person, team_id: TEAM, email, token: hex(64), made_by: TEST_AGENT, reminders: false }), 'recruit page')
  }
  await read(db.from('pending_signups').upsert({ email, role: ROLE[kind], created_at: new Date().toISOString() }), 'sign-up hold')
  const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, app_metadata: { role: ROLE[kind], robot: run.id }, user_metadata: { full_name: name }, ...(kind === 'recruit' && { role: 'recruit' }) })
  if (error) throw Object.assign(new Error(`account ${kind}: ${scrub(error.message)}`), { slow: tired(error) })
  who.id = data.user.id
  run.people.push({ id: who.id, as, kind })
  // An account marked is_test sees sample pages, so agents and leaders are is_demo only: they see the real ones.
  const now = new Date().toISOString(), test = kind === 'va' || kind === 'recruit'
  await read(db.from('profiles').update({ full_name: name, is_demo: true, is_test: test, timezone: 'America/Chicago', timezone_confirmed_at: now, terms_accepted_at: now }).eq('id', who.id), 'flags')
  if (kind === 'recruit') { await read(db.rpc('recruit_account', { p_person: who.person, p_user: who.id }), 'recruit account'); return who }
  await read(db.from('agent_intro_seen').upsert({ user_id: who.id, how: 'existing' }), 'intro video')
  if (AGENTS[kind]) {
    await read(db.rpc('agent_team_put', { p_agent: who.id, p_team: TEAM, p_how: 'admin', p_by: TEST_AGENT }), 'team')
    if (kind === 'leader') await read(db.from('agent_team_members').update({ role: 'leader' }).eq('agent_id', who.id).eq('team_id', TEAM), 'leader')
    if (kind !== 'empty') await read(db.from('athena_people').insert({ agent_id: who.id, is_on: true, cap_cents: 20 }), 'Athena')
  }
  if (kind === 'full') await fill(run, who)
  return who
}

// One made-up lead. A booked one gets its event, so the time shows. first_call_outcome stays empty (that starts texts).
export async function addLead(run, who, { name, stage = 'new', outcome = null, at = null, ...more } = {}) {
  const row = await read(db.from('leads').insert({
    source: 'google_maps', business_name: `Robot ${name}`, contact_name: `Robot ${name}`, phone: phone(), city: 'Austin', state: 'TX', status: 'New',
    lead_type: 'general_life', inbound_stage: stage, outcome, outcome_at: outcome && new Date().toISOString(),
    assigned_rep_id: who.id, delivered_at: new Date().toISOString(), is_sample: true, from_sheet: true, ...more,
  }).select('id, assigned_rep_id').single(), `lead ${stage}`)
  track(run, 'leads', row.id)
  if (row.assigned_rep_id !== who.id) throw new Error(`lead ${stage}: it didn't stay with its robot`)
  if (at) await read(db.from('inbound_events').insert({ lead_id: row.id, agent_id: who.id, kind: 'booked', state: 'done', at: new Date().toISOString(), label: 'Appointment booked', detail: { appointment_at: at }, is_sample: true, actor_name: 'Robot', actor_role: 'system' }), 'booked time')
  return row.id
}
// One made-up client. Never handed to a VA, never called.
export async function addClient(run, who, { first, last = cap(run.id), ap = 900, sold = 20, ...more }) {
  const day = new Date(Date.now() - sold * 864e5).toISOString().slice(0, 10)
  const row = await read(db.from('policies').insert({
    agent_id: who.id, client_first_name: `Robot ${first}`, client_last_name: last, client_phone: phone(), client_city: 'Austin', state: 'TX', client_timezone: 'America/Chicago',
    policy_sold_date: day, effective_date: day, monthly_premium: +(ap / 12).toFixed(2), status: 'In Effect', product_name: 'Whole Life', carrier_name: 'Americo', source: 'agent_added', draft_day: 10,   // no draft day = the portal doesn't call it a client yet
    fulfillment_assigned: false, is_sample: true, ...more,
  }).select('id').single(), 'client')
  return track(run, 'policies', row.id)
}
async function fill(run, who) {
  // 8 AM to 8 PM every day, so a job can book whatever day it runs. An "empty" agent has none, like a new one.
  await read(db.from('agent_working_hours').insert([1, 2, 3, 4, 5, 6, 7].map(weekday => ({ agent_id: who.id, weekday, start_time: '08:00', end_time: '20:00' }))), 'working hours')
  ;[who.leads, who.policies] = await Promise.all([
    Promise.all([
      addLead(run, who, { name: 'Ann New' }), addLead(run, who, { name: 'Bo Contacting', stage: 'contacting' }),
      addLead(run, who, { name: 'Cy Booked', stage: 'booked', at: inDays(2) }), addLead(run, who, { name: 'Di Waiting', stage: 'booked', at: inDays(-1) }),
      addLead(run, who, { name: 'Ed Followup', stage: 'follow_up', outcome: 'follow_up', follow_up_at: inDays(1) }),
      addLead(run, who, { name: 'Flo Lost', stage: 'lost', outcome: 'not_interested', outcome_reason: 'Not interested' }),
    ]),
    Promise.all([addClient(run, who, { first: 'Gus' }), addClient(run, who, { first: 'Hal', ap: 1320, sold: 60 }), addClient(run, who, { first: 'Ivy', ap: 640, sold: 200 })]),
  ])
}

// ── waiting ── for the copy to be free, to answer quickly again, or to take sign-ins again. The time limits stand still meanwhile.
let idle = 0, idleFrom = 0
const waiting = async fn => { idleFrom ||= Date.now(); try { return await fn() } finally { if (idleFrom) idle += Date.now() - idleFrom; idleFrom = 0 } }
export const waited = () => idle + (idleFrom && Date.now() - idleFrom)
// How often the copy was too slow for the portal so far (an answer took over 5 seconds, 8 with the wait in our own line, or was given up), when that
// was last, and what all windows together fetched.
export const copyWas = { slow: 0, at: 0, asked: 0, bytes: 0 }
export const tooSlow = page => { copyWas.slow++; copyWas.at = Date.now(); if (page) page.lost = true }   // page: this one never got its answer
// Is this page still catching up with a slow copy? Only when it waits for an answer, or one came in too late a moment ago. A page that has had everything
// for 8 seconds isn't going to do more, however slowly it opened. lost: it lacks something until it's loaded again.
export const waits = page => Date.now() - copyWas.at < 8000 || [...page.flying.keys()].some(r => new URL(r.url()).host === DB_HOST)
export const lagging = page => page.lost || waits(page)

// ── signing in ── a one-time link is made and used at once; nothing is emailed. One session per person, in memory only, and a new one after 40
// minutes, because a window open that long has traded the old one in by itself. The copy takes about 30 sign-ins in 5 minutes from everybody together.
const sessions = new WeakMap()
export async function signIn(who) {
  const had = sessions.get(who)
  if (had && Date.now() - had.at < 40 * 60e3) return had.session
  for (let n = 0; ; n++) {
    try { const session = await copySignIn(who.email); sessions.set(who, { session, at: Date.now() }); return session }
    catch (e) { if (n === 6 || !(e.status === 429 || /rate limit|too many/i.test(e.message))) throw Object.assign(new Error(`sign-in: ${scrub(e.message)}`), { slow: tired(e) }); if (!n) console.log('     The copy takes no more sign-ins for a moment. Waiting.'); await waiting(() => sleep(60e3)) }
  }
}

// ── the guard ── every save and every server function is refused unless its name is on a list. A database call that can only read
// (the database itself marks those) is let through; the ones below write only the viewer's own small marks, their own Tracker view, or tidy up
// after themselves when a page opens (the admin's Bank tab).
const VIEW = ['device_sign_in', 'presence_ping', 'mark_app_arrival', 'mark_agent_intro', 'notifications_mark_read', 'team_news_read', 'athena_home', 'my_carrier_emails',
  'recruit_home', 'team_ai_home', 'team_tracker', 'team_tracker_asks', 'leader_link', 'join_team_view', 'admin_number_bank', 'owner_tests', 'admin_whats_new_seen']
const MARKS = ['POST policy_message_reads', 'POST direct_message_reads'], LOOKS = ['agent-billing:stripe_check', 'fulfillment-call:test_ready', 'self-signup:status']   // "I've read this", and a function that only looks
// What a job may save: { rpc: [names], fn: ['function' or 'function:action'], table: ['METHOD name'], auth: ['verify' | 'signin' | 'password' | 'logout'], storage: true }
export const allowed = (...lists) => {
  const out = { rpc: [], fn: [], table: [], auth: [], storage: false }
  for (const x of lists.flat()) for (const [k, v] of Object.entries(x)) { if (!(k in out)) throw new Error(`A job can't allow "${k}"`); if (k === 'storage') out.storage = v; else out[k].push(...v) }
  return out
}
// Every function the copy has, and which of them can only read.
let calls
const known = () => calls ??= change("select proname as name, bool_and(provolatile in ('s', 'i')) as reads from pg_proc where pronamespace = 'public'::regnamespace group by 1")
  .then(rows => { const names = l => new Set(l.map(r => r.name)), out = { all: names(rows), reads: names(rows.filter(r => r.reads)) }; if (out.reads.size < 50) throw new Error('The list of read-only calls looks wrong'); return out })
  .catch(e => { calls = null; throw Object.assign(e, { slow: tired(e) }) })

// Returns '' when a call may go out, or the plain name of what was refused. "no such ..." = a name that doesn't exist: the page asked for the wrong thing.
export function refuse({ method, url, body = '' }, allow, calls, uid) {
  const u = new URL(url), read = method === 'GET' || method === 'HEAD'
  if (u.protocol === 'data:' || u.protocol === 'blob:') return ''
  if (u.origin === HOME) return read ? '' : `${method} ${u.pathname}`
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.host)) return read ? '' : `${method} ${u.host}`
  if (u.host !== DB_HOST) return `${method} ${u.host}`
  if (method === 'OPTIONS') return ''
  const [, area, v, ...rest] = u.pathname.split('/'), name = rest[0] || ''
  if (area === 'functions') {
    let b = {}; try { b = JSON.parse(body) || {} } catch { /* no body */ }
    const action = String(b.action || '')
    return allow.fn.includes(name) || (action && [...allow.fn, ...LOOKS].includes(`${name}:${action}`)) ? '' : `${existsSync(join(ROOT, 'supabase', 'functions', name)) ? '' : 'no such '}function ${name}${action ? `:${action}` : ''}`
  }
  if (area === 'rest' && name === 'rpc') return calls.reads.has(rest[1]) || VIEW.includes(rest[1]) || allow.rpc.includes(rest[1]) ? '' : `${calls.all.has(rest[1]) ? '' : 'no such '}call ${rest[1]}`
  if (read) return ''
  if (area === 'rest') {
    // the portal's own crash line: a signal the robot reads, and it goes with the account
    if (name === 'bug_reports' && method === 'POST' && uid) { try { const b = [JSON.parse(body)].flat(); if (b.every(x => x.reporter_id === uid && /^\[Automatic\]/.test(x.description))) return '' } catch { /* refuse */ } }
    return [...allow.table, ...MARKS].includes(`${method} ${name}`) ? '' : `${method} ${name}`
  }
  if (area === 'storage') return allow.storage || (rest[0] === 'object' && ['sign', 'list'].includes(rest[1])) ? '' : `${method} storage`
  if (area === 'auth') {
    if (name === 'token' && u.searchParams.get('grant_type') === 'refresh_token') return ''
    if (name === 'token' && u.searchParams.get('grant_type') === 'password' && allow.auth.includes('signin')) return ''   // right after it made its own account
    if (name === 'verify' && allow.auth.includes('verify')) return ''
    if (name === 'logout' && allow.auth.includes('logout')) return ''
    if (name === 'user' && method === 'PUT' && allow.auth.includes('password')) return ''
    return `sign-in ${name}`
  }
  return `${method} ${area}/${v}/${name}`
}

// ── opening the portal ── one window at a time, and none while the copy is slow: other builders use it too.
// The copy gets an allowance of fast disk a day. Once everybody together has used it up, it crawls, and may need to sleep and wake to get over it. So a slow
// copy gets one light question now and then until it answers quickly again. false = the run has no patience left, and then the run ends (index.mjs).
let patience = 10 * 60e3
export const patient = ms => { patience = ms }
export const worn = () => patience <= 0
export const calm = () => waiting(async () => {
  for (let n = 0, from = Date.now(); ; n++) {
    const t = Date.now(), { error } = await db.from('agent_teams').select('id').eq('id', TEAM).abortSignal(AbortSignal.timeout(5000)), long = n > 12
    if (!error && Date.now() - t < 1200) { if (long) patience -= Date.now() - from; return true }   // a short wait costs no patience
    if (Date.now() - from >= patience) { patience = 0; return false }
    if (n === 12) console.log('     The copy is very slow. Waiting until it answers quickly again.')
    await sleep(n < 12 ? 4000 : 30e3)
  }
})
export const SLOW = 'The copy is too slow right now, so the robot stopped adding to it'
let seat = Promise.resolve()
// A page asks for 30 or 40 things at once, and the copy is a very small machine (2 slow processors, under half a gigabyte of memory): a few at a
// time go through, the rest wait their turn here. page.flying says since when each one is out (0 = still waiting here), asked when the page wanted it.
const AT_ONCE = Number(process.env.ROBOT_AT_ONCE) || 4
const asked = new WeakMap()
let out = new Set(), line = []
const next = () => { if (out.size < AT_ONCE) line.shift()?.() }
// false = the page or the window went away while this one waited, so it isn't sent at all
async function passes(page, r) {
  const mine = out
  if (out.size >= AT_ONCE) await new Promise(ok => line.push(ok))
  if (mine !== out) return false
  if (page.gone.has(r)) { next(); return false }
  out.add(r); page.flying.set(r, Date.now()); setTimeout(() => { if (page.flying.has(r)) tooSlow(page); asked.delete(r); back(page, r) }, 12e3).unref()
  return true
}
const back = (page, r) => { page.flying.delete(r); page.gone.add(r); if (out.delete(r)) next() }
const emptyLane = () => { const left = line; out = new Set(); line = []; left.forEach(ok => ok()) }
// A full load of a page: whatever the last page still asked for no longer counts.
export const forget = page => { for (const r of [...page.flying.keys()]) back(page, r) }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.ico': 'image/x-icon' }
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
export const checkPortal = (dist = COPY_PORTAL) => {
  if (!existsSync(join(dist, 'index.html')) || !readdirSync(join(dist, 'assets')).some(f => f.endsWith('.js') && readFileSync(join(dist, 'assets', f), 'utf8').includes(`${COPY}.supabase`))) throw new Error(`${dist} isn't a portal that talks to the copy. Build it: npm run copy -- portal`)
  return dist
}

// person: from make(), or null for signed out. path: where to go first (null = nowhere yet).
// pref: what they picked in Settings, when it isn't simply the theme ('system' = it follows the computer, so a window can change it live).
// wide: 1280, or under 768 for the phone portal. allow: what this window may save, see allowed(); 'all' = anything (a person's own look around).
// The page gets: problems [{ kind, saw }] (crash, request, log, toast), blocked [names], who, size, theme, and leave() to close it.
export async function open(browser, person, { wide = 1280, theme = 'light', pref = theme, allow = [], dist, path = '/agent', appSheet = false } = {}) {
  dist = checkPortal(dist || undefined)
  let leave; const before = seat; seat = new Promise(ok => { leave = ok }); await before
  let ctx, left = false
  const close = async () => { if (left) return; left = true; try { await ctx?.close() } finally { emptyLane(); leave() } }
  try {
    if (!await calm()) throw Object.assign(new Error(SLOW), { slow: true })
    const [session, calls] = await Promise.all([person ? signIn(person) : null, known()]), lists = allow === 'all' ? null : allowed(allow), small = wide < 768
    ctx = await browser.newContext({ viewport: { width: wide, height: small ? 844 : 800 }, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'America/Chicago', locale: 'en-US', colorScheme: theme, ...(small && { isMobile: true, hasTouch: true, userAgent: PHONE_UA }) })
    await ctx.addInitScript(({ key, session, pref, uid, sheet }) => {
      if (top !== window || location.protocol === 'about:') return
      try {
        if (localStorage.getItem('robot') !== '1') {   // once per window, so a sign-out inside the portal stays signed out
          localStorage.setItem('robot', '1'); localStorage.setItem('ohvara-theme', pref)
          if (session) { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(key, session) }
        }
        if (uid && !sheet) sessionStorage.setItem('ohvara.getappShown', JSON.stringify({ u: uid, at: Date.now() }))
      } catch { /* no storage here */ }
      addEventListener('click', e => { const a = e.target.closest?.('a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"]'); if (a) e.preventDefault() }, true)
    }, { key: SESSION_KEY, session: session && JSON.stringify(session), pref, uid: person?.id, sheet: appSheet })
    const page = await ctx.newPage()
    Object.assign(page, { problems: [], blocked: [], flying: new Map(), gone: new WeakSet(), lost: false, who: person?.kind || 'signed out', person, size: small ? 'phone' : 'computer', theme, leave: close })
    const note = (kind, saw) => { saw = scrub(saw).slice(0, 220); if (!page.problems.some(p => p.kind === kind && p.saw === saw)) page.problems.push({ kind, saw }) }
    await ctx.routeWebSocket(u => u.host !== DB_HOST, ws => { page.blocked.push(`socket ${new URL(ws.url()).host}`); ws.close() })
    await ctx.route('**/*', route => guard(route, { page, lists, calls, dist, uid: person?.id }))
    // slow answers, and how much came back: the free plan gives live and the copy 5 GB a month together
    const ours = r => new URL(r.url()).host === DB_HOST
    page.on('request', r => { if (/^http/.test(r.url())) { asked.set(r, Date.now()); page.flying.set(r, ours(r) ? 0 : Date.now()) } })
    page.on('requestfailed', r => back(page, r))
    page.on('requestfinished', async r => { const since = page.flying.get(r); back(page, r); if (!ours(r)) return; copyWas.asked++; if ((since && Date.now() - since > 5000) || Date.now() - asked.get(r) > 8000) tooSlow(); const s = await r.sizes().catch(() => null); if (s) copyWas.bytes += s.responseBodySize + s.responseHeadersSize })
    page.on('response', async r => { if (r.status() >= 500 && ours(r) && (r.status() > 500 || (await r.json().catch(() => ({}))).code === '57014')) tooSlow(page) })
    page.on('domcontentloaded', () => { page.lost = false })
    page.on('pageerror', e => note('crash', e.message))
    page.on('console', m => { if (m.type() === 'error' && /^\[(ErrorBoundary|Part|admin shell crash)\]/.test(m.text())) note('crash', m.text()) })
    page.on('response', r => {
      const u = new URL(r.url())
      if (r.status() >= 400 && !r.headers()['x-robot'] && (u.origin === HOME || u.host === DB_HOST)) note('request', `${r.request().method()} ${u.pathname.replace(/^\/(rest|functions)\/v1\//, '')} answered ${r.status()}`)
    })
    page.on('requestfailed', r => { const u = new URL(r.url()), why = r.failure()?.errorText || ''; if (!/ABORTED|BLOCKED_BY_CLIENT/.test(why) && (u.origin === HOME || u.host === DB_HOST)) note('request', `${r.method()} ${u.pathname} failed (${why})`) })
    if (path) await page.goto(HOME + path, { waitUntil: 'domcontentloaded', timeout: 45e3 })
    return page
  } catch (e) { await close(); throw e }
}
async function guard(route, { page, lists, calls, dist, uid }) {
  const req = route.request(), method = req.method(), url = req.url()
  try {
    if (url.startsWith(`${HOME}/`) && method === 'GET') {
      const root = resolve(dist); let f = resolve(join(root, decodeURIComponent(new URL(url).pathname)))
      if (!(f + sep).startsWith(root + sep) || !existsSync(f) || statSync(f).isDirectory()) f = join(root, 'index.html')
      return await route.fulfill({ body: readFileSync(f), contentType: TYPES[extname(f)] || 'application/octet-stream' })
    }
    const no = lists ? refuse({ method, url, body: method === 'GET' ? '' : req.postData() || '' }, lists, calls, uid) : new URL(url).host === DB_HOST || /^(data|blob):|fonts\.(googleapis|gstatic)\.com/.test(url) ? '' : `${method} ${new URL(url).host}`
    // P1278: the page built for the copy has no key for the bot check, and the copy's server takes anything. A window that makes an account and signs in is told the check is off.
    if (!no && lists?.auth.includes('signin') && /\/v1\/self-signup$/.test(new URL(url).pathname) && /"status"/.test(req.postData() || '')) { if (!await passes(page, req)) return; const a = await route.fetch(); return await route.fulfill({ response: a, json: { ...await a.json(), bot_check: false } }) }
    if (!no) return new URL(url).host !== DB_HOST || await passes(page, req) ? await route.continue() : undefined
    const open_ = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' }, h = { ...open_, 'x-robot': 'blocked' }
    if (no.startsWith('no such ')) return await route.fulfill({ status: 404, headers: open_, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: `There is ${no}` }) })   // counts as a failed request
    page.blocked.push(no)
    if (req.isNavigationRequest()) return await route.abort('blockedbyclient')
    return await route.fulfill({ status: 403, headers: h, contentType: 'application/json', body: JSON.stringify({ code: 'ROBOT', message: 'The robot tester never saves this', error: 'The robot tester never saves this' }) })
  } catch (e) { if (!/closed|already handled/i.test(e.message)) { try { await route.abort() } catch { /* window went away */ } } }
}

// Runs inside the page: no loader anywhere, and some words on screen. The walk (walk.mjs) asks it too.
export const loaded = () => {
  const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({ visibilityProperty: true }) }
  if (document.querySelector('.ol.is-on, html.ol-hold')) return false
  if ([...document.querySelectorAll('.lw:not(.lw-ghost), .lw-line')].some(e => !e.closest('[inert],.a31-load') && seen(e))   /* .a31-load only waits to be scrolled to */) return false
  return (document.body?.innerText || '').replace(/\s+/g, '').length > 20
}
// Waits until the portal has finished loading: no loader, some words on screen, and a short quiet moment. false = it never did.
export async function settle(page, { ms = 30e3, quiet = 500 } = {}) {
  const ready = () => page.evaluate(loaded).catch(() => false)
  for (let since = 0, end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    if (!await ready()) since = 0
    else if (!since) since = Date.now()
    else if (Date.now() - since >= quiet) return true
  }
  return false
}

// ── one failure ──
// why: what it's really about. The same trouble on several pages is one line on the bug list.
export async function problem(page, { kind = 'page', did, saw, why, late = false, at = page && address(page.url()), key }) {
  if (kind === 'crash' && !key) { key = crashKey(at, saw); why = crashWords(saw); saw = `an error in the page: ${why}` }
  const p = { key: key || `${kind} ${at} ${plain(saw)}`, kind, why, late, who: page?.who || 'robot', size: page?.size || '', theme: page?.theme || '', page: at || '', did: scrub(did), saw: scrub(saw), shot: null }
  // the picture is held in memory until report.mjs keeps it; a place that shows a private link is painted over
  const pic = page && !page.isClosed() ? await page.screenshot({ type: 'jpeg', quality: 60, scale: 'css', timeout: 8000, mask: [page.locator('[data-made-link], input[type="password"]')] }).catch(() => null) : null
  Object.defineProperty(p, 'pic', { value: pic, enumerable: false })
  return p
}

// ── taking it all away ── one call to the copy (clean.sql) that removes this run's people and everything of theirs, and whatever a run
// that crashed over 3 hours ago left. everywhere: also looks through every table for anything clean.sql forgot; for whoever adds a job.
export async function cleanup(run, { everywhere = false } = {}) {
  const make = readFileSync(new URL('./clean.sql', import.meta.url), 'utf8')
  const ids = l => `array[${l.map(q).join(',')}]::uuid[]`, mine = `${q(run.id)}, ${ids(run.leads)}, ${ids(run.policies)}, ${ids(run.team_people)}`
  const [{ files }] = await change(`${make}; select copy.robot_files(${mine}) as files`)   // the files first: once their rows are gone, nobody knows them
  if (files.length) { const { error } = await db.storage.from('recruit-files').remove(files); if (error) throw new Error(`recruit files: ${scrub(error.message)}`) }
  const [{ gone }] = await change(`set session_replication_role = replica; select copy.robot_logs(${mine}); reset session_replication_role; select copy.robot_clean(${mine}, ${everywhere}) as gone`)
  if (gone.left.length) throw new Error(`Left behind by run ${run.id}: ${gone.left.join(', ')}. Add it to scripts/robot/clean.sql`)
  return gone
}

// ── turns ── one robot at a time on this computer (two in one folder count as the same builder on the copy), and one builder at a time on
// the copy. A robot that crashed loses its turn.
const TURN = join(RUNS, 'turn')
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
let since = 0, renew, resting = false
const mine = async wait => {
  for (const from = Date.now(); ;) {   // a copy that doesn't answer at all is asked again while there is patience
    try { await waiting(() => copyTurn('the robot tester', { wait })); break } catch (e) { if (!tired(e) || Date.now() - from > patience) throw e; await waiting(() => sleep(30e3)) }
  }
  since = Date.now(); resting = false
}
export async function takeTurn(ms = 30 * 60e3) {
  mkdirSync(RUNS, { recursive: true })
  for (let end = Date.now() + ms, said = false; ; await sleep(1500)) {
    try { writeFileSync(TURN, String(process.pid), { flag: 'wx' }); process.on('exit', () => rmSync(TURN, { force: true })); break } catch (e) { if (e.code !== 'EEXIST') throw e }
    let pid = 0; try { pid = Number(readFileSync(TURN, 'utf8')) } catch { continue }
    if (pid && !alive(pid)) { rmSync(TURN, { force: true }); continue }
    if (Date.now() > end) throw new Error('Another robot in this folder has been running for 30 minutes')
    if (!said) { said = true; console.log('Another robot in this folder is running. Waiting for it to finish.') }
  }
  await mine(ms)
  renew = setInterval(() => { if (!resting) copyTurn('the robot tester', { wait: 0 }).catch(() => {}) }, 4 * 60e3).unref()
}
// Between two parts of a long run: after 8 minutes, whoever is waiting for the copy goes first (they ask every 5 seconds).
export async function breather() {
  if (!since || Date.now() - since < 8 * 60e3) return
  resting = true
  for (let n = 1; ; n++) {
    try { await free(); await waiting(() => sleep(15e3)); return await mine(30 * 60e3) }
    catch (e) { if (n === 3 || /has had the copy/.test(e.message)) throw e; await sleep(10e3) }
  }
}
// A page that froze never answers anything. frozen: the walk says so and goes on in a new window.
export const within = (answer, ms = 60e3) => { let t; return Promise.race([answer, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('the page froze'), { frozen: true })), ms) })]).finally(() => clearTimeout(t)) }
export const FROZE = 'the page froze: for a whole minute nothing on it answered'
export const answers = page => within(page.evaluate(() => 1).catch(() => 0))
// Does something on a page, and stops as soon as the page itself no longer answers.
export async function awake(page, work) {
  let over = false
  const watch = async () => { while (!over && !page.isClosed()) { await answers(page); await sleep(2e3) } await new Promise(() => {}) }
  try { return await Promise.race([work(), watch()]) } finally { over = true }
}
export const giveBack = async () => { clearInterval(renew); if (since) await free().catch(() => {}) }
