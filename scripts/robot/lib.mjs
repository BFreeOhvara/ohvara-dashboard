// P1248: the robot tester's core. It runs on the test copy only (P1259), never on live. It makes test accounts on the copy's CC Test Agency,
// signs them in with one-time links, opens the portal behind a guard that refuses every save not on a list, and removes everything it made.
// Hard rules: only CC Test Agency; only robot.<run>.<as>@notices.ohvara.com; a delete always goes by id, after checking the owner.
// Never print, save or photograph a key, a link or a session.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { COPY, keys, onlyOnCopy } from '../copy/db.mjs'
import { free, turn as copyTurn } from '../copy/turn.mjs'

export const HOME = 'https://portal.ohvara.com'
export const TEAM = 'bd8e5c95-dbef-46df-bc48-4bafbb1ce654'          // CC Test Agency, and never another
export const TEST_AGENT = '3f2b2df7-40b1-4921-80e2-09981c819642'    // only signs for team changes and keeps the bug lines
const NEVER_TOUCH = new Set([TEST_AGENT, '7e570000-0000-4000-8000-000000000002', '402a7a07-c9b0-428f-9b9d-ff2b6480bed0'])
const EMAIL = /^robot\.([a-z]{6})\.([a-z]{2,20})@notices\.ohvara\.com$/   // dots: a dash would look like an agent's payment address
const OLD = 2 * 3600e3
// The first practice account has one line in the billing log, which can't be deleted, so the account stays: hidden, off the team, locked.
const STUCK = new Set(['mksbvk'])
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const RUNS = join(ROOT, '.robot')

// ── settings ── P1259: the test copy, always. The keys are asked for when it starts and never written down. Pointed anywhere else, it stops here.
const { url: URL_, anon: ANON, service: KEY } = await keys()
onlyOnCopy('The robot tester', process.env.ROBOT_URL || URL_, ANON, KEY)
const COPY_PORTAL = join(ROOT, 'dist-copy')   // the portal built to talk to the copy: npm run copy -- portal
const DB_HOST = new URL(URL_).host
export const SESSION_KEY = `sb-${DB_HOST.split('.')[0]}-auth-token`
const still = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
export const db = createClient(URL_, KEY, still)
export const asPerson = session => createClient(URL_, ANON, { ...still, global: { headers: { Authorization: `Bearer ${session.access_token}` } } })

// Takes anything secret-looking out of words that will be printed or kept.
export const scrub = s => String(s ?? '').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '(token)').replace(/\b[0-9a-f]{32,}\b/gi, '(code)').replace(/([?&#](?:token|token_hash|t|code|apikey|access_token|refresh_token)=)[^&\s]+/gi, '$1(hidden)').replace(/\s+/g, ' ').trim()
const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${scrub(error.message)}`); return data }
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// ── a run ── the list on disk holds ids only, so a crashed run can still be cleaned up
const letters = n => Array.from({ length: n }, () => 'bcdfghjklmnpqrstvwxz'[Math.floor(Math.random() * 20)]).join('')
const cap = s => s[0].toUpperCase() + s.slice(1)
const LISTS = ['people', 'leads', 'policies', 'team_people']
const save = run => { mkdirSync(RUNS, { recursive: true }); writeFileSync(join(RUNS, `${run.id}.json`), JSON.stringify(run)) }
export function newRun() {
  const run = { id: letters(6), at: new Date().toISOString(), ...Object.fromEntries(LISTS.map(k => [k, []])) }
  save(run)
  return run
}
export const emailFor = (run, as) => `robot.${run.id}.${as}@notices.ohvara.com`
export const nameFor = (run, as) => `Robot ${cap(as)} ${cap(run.id)}`
// Write down a row a job made. table: leads | policies | team_people
export function track(run, table, id) {
  if (!LISTS.includes(table) || table === 'people') throw new Error(`The robot doesn't track ${table}`)
  if (id && !run[table].includes(id)) { run[table].push(id); save(run) }
  return id
}

// ── making people ──
const AGENTS = { empty: 'member', full: 'member', leader: 'leader' }
const ROLE = { empty: 'agent', full: 'agent', leader: 'agent', recruit: 'recruit', va: 'fulfillment' }
// Accounts are made one after another: two with the same first name at the same moment are given the
// same agent code (DS-ROBO) and the second is refused.
let turn = Promise.resolve()
const oneByOne = fn => { const mine = turn.then(fn); turn = mine.catch(() => {}); return mine }
let n = 0
const phone = () => `+1512555${String(100 + (n++ % 100)).padStart(4, '0')}`   // 512-555-0100 to 0199: numbers nobody has

// kinds: empty (agent, nothing in it), full (agent with leads and clients), leader (Team Leader), recruit, va.
// as: a second one of a kind in the same run needs its own word (letters only), e.g. { as: 'recruitb' }.
// recruit { account: false }: only their row on the Tracker, for a job that sends the portal itself.
export async function make(run, kind, { as = kind, account = true, athena = kind === 'full' || kind === 'leader' } = {}) {
  if (!ROLE[kind]) throw new Error(`No such kind: ${kind}`)
  const email = emailFor(run, as), name = nameFor(run, as)
  if (!EMAIL.test(email)) throw new Error(`"${as}" must be 2 to 20 small letters`)
  const who = Object.defineProperty({ kind, as, email, name }, 'run', { value: run })
  if (kind === 'recruit') {
    const row = await must(db.from('team_people').insert({ team_id: TEAM, name, step: 'studying' }).select('id').single(), 'recruit row')
    who.person = track(run, 'team_people', row.id)
    if (!account) return who
    await must(db.from('team_path').insert({ person_id: row.id, team_id: TEAM, email, token: hex(64), made_by: TEST_AGENT, reminders: false }), 'recruit page')
  }
  who.id = (await oneByOne(async () => {
    await must(db.from('pending_signups').upsert({ email, role: ROLE[kind], created_at: new Date().toISOString() }), 'sign-up hold')
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, ...(kind === 'recruit' && { role: 'recruit' }), app_metadata: { role: ROLE[kind], robot: run.id }, user_metadata: { full_name: name } })
    if (error) { await db.from('pending_signups').delete().eq('email', email); throw new Error(`account ${kind}: ${scrub(error.message)}`) }
    return data.user
  })).id
  run.people.push({ id: who.id, as }); save(run)
  // Only is_demo is set: the database makes a demo account free by itself. Setting billing_exempt here as well writes a line in the
  // billing log, which can never be deleted, and then neither can the account.
  const now = new Date().toISOString(), test = kind === 'va' || kind === 'recruit'
  await must(db.from('profiles').update({ full_name: name, is_demo: true, is_test: test, timezone: 'America/Chicago', timezone_confirmed_at: now, terms_accepted_at: now }).eq('id', who.id), 'flags')
  const flags = await must(db.from('profiles').select('is_demo, is_test, billing_exempt').eq('id', who.id).single(), 'read flags')
  if (!flags.is_demo || !flags.billing_exempt || flags.is_test !== test) throw new Error('The new account is not marked as a free test account')
  if (kind === 'recruit') { await must(db.rpc('recruit_account', { p_person: who.person, p_user: who.id }), 'recruit account'); return who }
  await must(db.from('agent_intro_seen').upsert({ user_id: who.id, how: 'existing' }), 'intro video')
  if (AGENTS[kind]) {
    // Joining a team someone pays the Dialer for would start a paid plan, so the robot stays off such a team.
    const paid = await must(db.from('agency_sponsorships').select('id').eq('team_id', TEAM).neq('status', 'ended').limit(1), 'sponsorships')
    if (paid.length) throw new Error('CC Test Agency has a paid plan for its agents: the robot will not join it')
    await must(db.rpc('agent_team_put', { p_agent: who.id, p_team: TEAM, p_how: 'admin', p_by: TEST_AGENT }), 'team')
    if (kind === 'leader') await must(db.from('agent_team_members').update({ role: 'leader' }).eq('agent_id', who.id).eq('team_id', TEAM), 'leader')
    if (athena) await must(db.from('athena_people').insert({ agent_id: who.id, is_on: true, cap_cents: 100 }), 'Athena')
  }
  if (kind === 'full') await fill(run, who)
  return who
}
const hex = len => Array.from(crypto.getRandomValues(new Uint8Array(len / 2)), b => b.toString(16).padStart(2, '0')).join('')

// One made-up lead. is_sample keeps it out of GoHighLevel, the AI caller and admin totals; from_sheet out of routing; general_life
// out of the appointment texts. A booked one gets its event, so the time shows. first_call_outcome stays empty (that starts texts).
export async function addLead(run, who, { name, stage = 'new', outcome = null, at = null, ...more } = {}) {
  const row = await must(db.from('leads').insert({
    source: 'google_maps', business_name: `Robot ${name}`, contact_name: `Robot ${name}`, phone: phone(), city: 'Austin', state: 'TX', status: 'New',
    lead_type: 'general_life', inbound_stage: stage, outcome, outcome_at: outcome && new Date().toISOString(),
    assigned_rep_id: who.id, delivered_at: new Date().toISOString(), is_sample: true, from_sheet: true, ...more,
  }).select('id, assigned_rep_id').single(), `lead ${stage}`)
  track(run, 'leads', row.id)
  if (row.assigned_rep_id !== who.id) throw new Error(`lead ${stage}: it didn't stay with its robot`)
  if (at) await must(db.from('inbound_events').insert({ lead_id: row.id, agent_id: who.id, kind: 'booked', state: 'done', at: new Date().toISOString(), label: 'Appointment booked', detail: { appointment_at: at }, is_sample: true, actor_name: 'Robot', actor_role: 'system' }), 'booked time')
  return row.id
}
// One made-up client. Never handed to a VA, never called.
export async function addClient(run, who, { first, last = cap(run.id), ap = 900, sold = 20, ...more }) {
  const day = new Date(Date.now() - sold * 864e5).toISOString().slice(0, 10)
  const row = await must(db.from('policies').insert({
    agent_id: who.id, client_first_name: `Robot ${first}`, client_last_name: last, client_phone: phone(), client_city: 'Austin', state: 'TX', client_timezone: 'America/Chicago',
    policy_sold_date: day, effective_date: day, monthly_premium: +(ap / 12).toFixed(2), status: 'In Effect', product_name: 'Whole Life', carrier_name: 'Americo', source: 'agent_added', draft_day: 10,   // no draft day = the portal doesn't call it a client yet
    fulfillment_assigned: false, is_sample: true, ...more,
  }).select('id').single(), 'client')
  return track(run, 'policies', row.id)
}
// Waits for every one even when one fails, so nothing is still being saved while the run is cleaned up.
const all = async list => { const r = await Promise.allSettled(list), no = r.find(x => x.status === 'rejected'); if (no) throw no.reason; return r.map(x => x.value) }
async function fill(run, who) {
  const inDays = (d, h = 17) => { const t = new Date(Date.now() + d * 864e5); t.setUTCHours(h, 0, 0, 0); return t.toISOString() }
  const [a, b] = await all([
    all([
      addLead(run, who, { name: 'Ann New' }), addLead(run, who, { name: 'Bo Contacting', stage: 'contacting' }),
      addLead(run, who, { name: 'Cy Booked', stage: 'booked', at: inDays(2) }), addLead(run, who, { name: 'Di Met', stage: 'met', at: inDays(-1) }),
      addLead(run, who, { name: 'Ed Followup', stage: 'follow_up', outcome: 'follow_up', follow_up_at: inDays(1) }),
      addLead(run, who, { name: 'Flo Lost', stage: 'lost', outcome: 'not_interested', outcome_reason: 'Not interested' }),
    ]),
    all([addClient(run, who, { first: 'Gus' }), addClient(run, who, { first: 'Hal', ap: 1320, sold: 60 }), addClient(run, who, { first: 'Ivy', ap: 640, sold: 200 })]),
  ])
  who.leads = a; who.policies = b
}

// ── signing in ── a one-time link is made and used at once, here; nothing is emailed. One session per person, in memory only.
const sessions = new WeakMap()
export function signIn(run, who) {
  if (!sessions.has(who)) sessions.set(who, enter(run, who).catch(e => { sessions.delete(who); throw e }))
  return sessions.get(who)
}
async function enter(run, who) {
  if (EMAIL.exec(who.email)?.[1] !== run.id) throw new Error('Only a robot of this run signs in')
  const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email: who.email })
  if (error) throw new Error(`sign-in link: ${scrub(error.message)}`)
  const r = await createClient(URL_, ANON, still).auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'email' })
  if (r.error || !r.data.session) throw new Error(`sign-in: ${scrub(r.error?.message || 'no session')}`)
  return r.data.session
}

// ── the guard ── every save and every server function is refused unless its name is on a list. A database call that can only read
// (the database itself marks those) is let through; the ones below write only the viewer's own small marks, or their own Tracker view.
const VIEW = ['device_sign_in', 'presence_ping', 'mark_app_arrival', 'mark_agent_intro', 'notifications_mark_read', 'team_news_read', 'athena_home', 'my_carrier_emails',
  'recruit_home', 'team_ai_home', 'team_tracker', 'team_tracker_asks', 'leader_link', 'join_team_view']
const NEVER_FN = /^(agent-billing|lead-spend|create-.*|generate-stripe-links|stripe-.*|number-bank|team-numbers|cell-verify|nipr-check|dialer-.*|fulfillment-.*|help-.*|twilio-.*|ai-caller|recovery-.*|lead-.*-sms|submit-mp-lead|recruit-call|team-apply|send-agent-invite|claim-invite|self-signup|account-email|delete-account|app-review-logins|doc-.*|fetch-secrets|carrier-hours)$/
const NEVER_RPC = /^(admin_|billing_|agency_|dialer_|lead_spend_|reactivation_|push_|va_)|^(agent_submit_deal|agent_submit_service_request|team_application_add|licence_review_request|start_my_carrier_email_test|set_live_transfers|athena_line_set|leader_link_call|lead_mark_no_show|deedstone_call_begin|team_leave|team_remove_member|agent_team_put)$/
// What each job may save. rpc: names. fn: 'function' or 'function:action'. table: 'METHOD name'. auth: verify | password | logout.
export const ALLOW = {
  sheet: { rpc: ['call_sheet_save', 'call_sheet_sold', 'call_sheet_not_sold'] },
  result: { rpc: ['set_inbound_outcome', 'lead_mark_sold'] },
  book: { rpc: ['agent_book_lead', 'agent_book_client_call'] },
  athena: { fn: ['athena:say'] },
  idea: { fn: ['athena:say', 'athena:tap'] },
  sendPortal: { fn: ['recruit-path:send', 'recruit-path:copy'], rpc: ['recruit_link'] },
  enter: { fn: ['recruit-path:look', 'recruit-path:enter'], auth: ['verify'] },
  checkin: { rpc: ['recruit_save'] },
  makeAgent: { fn: ['recruit-path:agent', 'recruit-path:agent_look'] },
  youIn: { fn: ['recruit-path:look', 'recruit-path:enter'], auth: ['verify', 'password'] },
}
export const allowed = (...names) => {
  const out = { rpc: [], fn: [], table: [], auth: [] }
  for (const x of names.flat()) for (const [k, v] of Object.entries(typeof x === 'string' ? ALLOW[x] ?? (() => { throw new Error(`No allow list called ${x}`) })() : x)) out[k].push(...v)
  return out
}
let readers
const readOnly = () => readers ??= fetch(`${URL_}/rest/v1/`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then(r => r.json())
  .then(j => new Set(Object.entries(j.paths).filter(([p, v]) => p.startsWith('/rpc/') && v.get).map(([p]) => p.slice(5))))
  .then(s => { if (s.size < 50) throw new Error('The list of read-only calls looks wrong'); return s })
  .catch(e => { readers = null; throw e })

// Returns '' when a call may go out, or the plain name of what was refused.
export function refuse({ method, url, body = '' }, allow, readers, uid, run) {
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
    // the recruit portal can email and make accounts: only for a person this run made, and only to that run's own address
    if (name === 'recruit-path' && ((b.id && !run?.team_people.includes(b.id)) || (b.email && EMAIL.exec(b.email)?.[1] !== run?.id) || (action === 'send' && !b.email))) return `function ${name}:${action} for someone else`
    return !NEVER_FN.test(name) && (allow.fn.includes(name) || (action && allow.fn.includes(`${name}:${action}`))) ? '' : `function ${name}${action ? `:${action}` : ''}`
  }
  if (area === 'rest' && name === 'rpc') {
    const fn = rest[1]
    return readers.has(fn) || VIEW.includes(fn) || (allow.rpc.includes(fn) && !NEVER_RPC.test(fn)) ? '' : `call ${fn}`
  }
  if (read) return ''
  if (area === 'rest') {
    // the portal's own crash line: a signal the robot reads, and it goes with the account
    if (name === 'bug_reports' && method === 'POST' && uid) { try { const b = [JSON.parse(body)].flat(); if (b.every(x => x.reporter_id === uid && /^\[Automatic\]/.test(x.description))) return '' } catch { /* refuse */ } }
    return allow.table.includes(`${method} ${name}`) ? '' : `${method} ${name}`
  }
  if (area === 'storage') return rest[0] === 'object' && ['sign', 'list'].includes(rest[1]) ? '' : `${method} storage`
  if (area === 'auth') {
    if (name === 'token' && u.searchParams.get('grant_type') === 'refresh_token') return ''
    if (name === 'verify' && allow.auth.includes('verify')) return ''
    if (name === 'logout' && allow.auth.includes('logout')) return ''
    if (name === 'user' && method === 'PUT' && allow.auth.includes('password')) return ''
    return `sign-in ${name}`
  }
  return `${method} ${area}/${v}/${name}`
}

// ── opening the portal ── 2 windows at once; the next open() waits for one to close. Never raise this: four at once on Dec 24 made
// the live database so slow that 22 calls timed out, 15 background jobs missed a turn and the admin's phone got 13 false alarms.
const MAX = 2
// Waits while the live database is slow, so the robot never piles on. false = it stayed slow for about a minute.
export async function calm() {
  for (let i = 0; i < 12; i++) { const t = Date.now(), { error } = await db.from('agent_teams').select('id').eq('id', TEAM); if (!error && Date.now() - t < 1200) return true; await sleep(4000) }
  return false
}
let busy = 0
const line = []
const seat = () => busy < MAX ? (busy++, Promise.resolve()) : new Promise((ok, no) => { const t = setTimeout(() => { line.splice(line.indexOf(go), 1); no(new Error('No free browser window after 3 minutes')) }, 180e3); const go = () => { clearTimeout(t); ok() }; line.push(go) })
const leave = () => { const next = line.shift(); if (next) next(); else busy-- }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.ico': 'image/x-icon' }
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

// person: from make(), or null for signed out. path: where to go first (null = nowhere yet).
// wide: 1280, or under 768 for the phone portal. allow: names from ALLOW, or lists. dist: a built copy to show instead of the live files.
// run: only needed when person is null and the page will use a recruit's link.
// The page gets: problems [{ kind, saw }] (crash, request, log, toast), blocked [names], who, size, theme, and leave() to close it.
export async function open(browser, person, { run = person?.run, wide = 1280, theme = 'light', allow = [], dist = COPY_PORTAL, path = '/agent', appSheet = false } = {}) {
  dist ||= COPY_PORTAL
  if (!existsSync(join(dist, 'index.html')) || !readdirSync(join(dist, 'assets')).some(f => f.endsWith('.js') && readFileSync(join(dist, 'assets', f), 'utf8').includes(`${COPY}.supabase`))) throw new Error(`${dist} isn't a portal that talks to the copy. Build it: npm run copy -- portal`)
  await seat()
  let ctx, left = false
  const out = async () => { if (left) return; left = true; try { await ctx?.close() } finally { leave() } }
  try {
    if (!await calm()) throw new Error('The live database is too slow right now, so the robot stopped adding to it')
    const [session, reads] = await Promise.all([person ? signIn(person.run, person) : null, readOnly()]), lists = allowed(allow), small = wide < 768
    ctx = await browser.newContext({ viewport: { width: wide, height: small ? 844 : 800 }, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'America/Chicago', locale: 'en-US', colorScheme: theme, ...(small && { isMobile: true, hasTouch: true, userAgent: PHONE_UA }) })
    await ctx.addInitScript(({ key, session, theme, uid, sheet }) => {
      if (top !== window || location.protocol === 'about:') return
      try {
        if (localStorage.getItem('robot') !== '1') {   // once per window, so a sign-out inside the portal stays signed out
          localStorage.setItem('robot', '1'); localStorage.setItem('ohvara-theme', theme)
          if (session) { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(key, session) }
        }
        if (uid && !sheet) sessionStorage.setItem('ohvara.getappShown', JSON.stringify({ u: uid, at: Date.now() }))
      } catch { /* no storage here */ }
      addEventListener('click', e => { const a = e.target.closest?.('a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"]'); if (a) e.preventDefault() }, true)
    }, { key: SESSION_KEY, session: session && JSON.stringify(session), theme, uid: person?.id, sheet: appSheet })
    const page = await ctx.newPage()
    Object.assign(page, { problems: [], blocked: [], who: person?.kind || 'signed out', person, size: small ? 'phone' : 'computer', theme, leave: out })
    const note = (kind, saw) => { saw = scrub(saw).slice(0, 220); if (!page.problems.some(p => p.kind === kind && p.saw === saw)) page.problems.push({ kind, saw }) }
    await ctx.routeWebSocket(u => u.host !== DB_HOST, ws => { page.blocked.push(`socket ${new URL(ws.url()).host}`); ws.close() })
    await ctx.route('**/*', route => guard(route, { page, lists, reads, dist, uid: person?.id, run, note }))
    page.on('pageerror', e => note('crash', e.message))
    page.on('console', m => { if (m.type() === 'error' && /^\[(ErrorBoundary|Part|admin shell crash)\]/.test(m.text())) note('crash', m.text()) })
    page.on('response', r => {
      const u = new URL(r.url())
      if (r.status() >= 400 && !r.headers()['x-robot'] && (u.origin === HOME || u.host === DB_HOST)) note('request', `${r.request().method()} ${u.pathname.replace(/^\/(rest|functions)\/v1\//, '')} answered ${r.status()}`)
    })
    page.on('requestfailed', r => { const u = new URL(r.url()), why = r.failure()?.errorText || ''; if (!/ABORTED|BLOCKED_BY_CLIENT/.test(why) && (u.origin === HOME || u.host === DB_HOST)) note('request', `${r.method()} ${u.pathname} failed (${why})`) })
    if (path) await page.goto(HOME + path, { waitUntil: 'domcontentloaded', timeout: 45e3 })
    return page
  } catch (e) { await out(); throw e }
}
async function guard(route, { page, lists, reads, dist, uid, run, note }) {
  const req = route.request(), method = req.method(), url = req.url()
  try {
    if (dist && url.startsWith(`${HOME}/`) && method === 'GET') {
      const root = resolve(dist); let f = resolve(join(root, decodeURIComponent(new URL(url).pathname)))
      if (!(f + sep).startsWith(root + sep) || !existsSync(f) || statSync(f).isDirectory()) f = join(root, 'index.html')
      return await route.fulfill({ body: readFileSync(f), contentType: TYPES[extname(f)] || 'application/octet-stream' })
    }
    const body = method === 'GET' ? '' : req.postData() || ''
    const crash = dist && /\/bug_reports/.test(url) && method === 'POST'   // a broken copy never writes its crash to the real list
    const no = crash ? 'POST bug_reports' : refuse({ method, url, body }, lists, reads, uid, run)
    if (crash) { try { note('crash', [JSON.parse(body)].flat()[0].description) } catch { /* not readable */ } }
    if (!no) return await route.continue()
    page.blocked.push(no)
    if (req.isNavigationRequest()) return await route.abort('blockedbyclient')
    const h = { 'x-robot': 'blocked', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' }
    return await route.fulfill({ status: 403, headers: h, contentType: 'application/json', body: JSON.stringify({ code: 'ROBOT', message: 'The robot tester never saves this', error: 'The robot tester never saves this' }) })
  } catch (e) { if (!/closed|already handled/i.test(e.message)) { try { await route.abort() } catch { /* window went away */ } } }
}

// Waits until the portal has finished loading: no loader, some words on screen, and a short quiet moment. false = it never did.
export async function settle(page, { ms = 30e3, quiet = 700 } = {}) {
  const ready = () => page.evaluate(() => {
    const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
    if (document.querySelector('.ol.is-on, html.ol-hold')) return false
    if ([...document.querySelectorAll('.lw:not(.lw-ghost), .lw-line')].some(e => !e.closest('[inert],.a31-load') && seen(e))   /* .a31-load only waits to be scrolled to */) return false
    return (document.body?.innerText || '').replace(/\s+/g, '').length > 20
  }).catch(() => false)
  for (let since = 0, end = Date.now() + ms; Date.now() < end; await sleep(120)) {
    if (!await ready()) since = 0
    else if (!since) since = Date.now()
    else if (Date.now() - since >= quiet) return true
  }
  return false
}

// ── one failure ── key never holds an id, a time, a count or a robot's name, so the same trouble has the same key every night
export const plain = s => scrub(s).toLowerCase().replace(/robot \w+( [a-z]{6}\b)?/g, 'someone').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '').replace(/https?:\/\/\S+/g, '').replace(/[0-9]+/g, '').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '').slice(0, 70).replace(/-$/, '')
export const address = u => new URL(u, HOME).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')
export async function problem(page, { kind = 'page', did, saw, at = page && address(page.url()), key }) {
  const p = { key: key || `${kind} ${at} ${plain(saw)}`, who: page?.who || 'robot', size: page?.size || '', theme: page?.theme || '', page: at || '', did: scrub(did), saw: scrub(saw), shot: null }
  // the picture is held in memory until report.mjs keeps it; a place that shows a private link is painted over
  const pic = page && !page.isClosed() ? await page.screenshot({ type: 'jpeg', quality: 60, scale: 'css', timeout: 8000, mask: [page.locator('[data-made-link], input[type="password"]')] }).catch(() => null) : null
  Object.defineProperty(p, 'pic', { value: pic, enumerable: false })
  return p
}

// ── taking it all away ──
// Who a run made: accounts on its list plus any with its email (a job's recruit gets one from the portal itself). Each is checked:
// the email must be a robot's and carry this run's word, and the account must be marked by the robot or be on this run's own list.
async function owners(run) {
  const rows = await must(db.from('profiles').select('id, email, role, deleted_at').like('email', `robot.${run.id}.%@notices.ohvara.com`), 'find robots')
  const listed = new Set(run.people.map(p => p.id)), ids = new Set([...rows.map(r => r.id), ...listed]), out = []
  for (const id of ids) {
    const { data, error } = await db.auth.admin.getUserById(id)
    if (error?.status === 404 || (!error && !data?.user)) continue
    if (error) throw new Error(`look up a robot: ${scrub(error.message)}`)
    const u = data.user, row = rows.find(r => r.id === id), m = EMAIL.exec(u.email || '')
    const ours = m?.[1] === run.id && (u.app_metadata?.robot === run.id || listed.has(id) || (!run.found && existsSync(join(RUNS, `${run.id}.json`))))
    if (NEVER_TOUCH.has(id) || !ours || row?.role === 'admin') throw new Error(`Refused: account ${id} is not one of this run's robots`)
    out.push(id)
  }
  return out
}
const inn = (table, col, ids, cols = 'id') => ids.length ? must(db.from(table).select(cols).in(col, ids), table) : Promise.resolve([])
const del = (table, col, ids) => ids.length ? must(db.from(table).delete().in(col, ids), `delete ${table}`) : null

// Every table with an id column, asked "do you still hold one of these ids?". Empty = nothing left. The audit log is kept on purpose.
let shape
export async function leftovers(ids, { skip = ['admin_audit_log'] } = {}) {
  ids = [...new Set(ids.filter(Boolean))]
  if (!ids.length) return []
  shape ??= await fetch(`${URL_}/rest/v1/`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } }).then(r => r.json()).then(j => Object.entries(j.definitions).map(([t, d]) => [t, Object.entries(d.properties || {}).filter(([, p]) => p.format === 'uuid').map(([c]) => c)]).filter(([t, c]) => c.length))
  const work = shape.filter(([t]) => !skip.includes(t)), found = [], list = ids.join(',')
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let w; (w = work.pop());) {
      const [t, cols] = w, { data, error } = await db.from(t).select(cols.join(',')).or(cols.map(c => `${c}.in.(${list})`).join(',')).limit(50)
      if (error) found.push({ table: t, unread: scrub(error.message) })
      else if (data.length) found.push({ table: t, rows: data.length, cols: cols.filter(c => data.some(r => ids.includes(r[c]))) })
    }
  }))
  return found
}

export async function cleanup(run) {
  const who = await owners(run)
  if (who.length) await must(db.from('profiles').update({ is_test: true }).in('id', who), 'hide robots')   // out of every list first
  // rows by recorded id, plus what the robots own; then each is checked again before it goes
  const paths = await inn('team_path', 'user_id', who, 'person_id')
  const people = (await Promise.all([inn('team_people', 'id', [...new Set([...run.team_people, ...paths.map(p => p.person_id)])], 'id, name, team_id, agent_id'), inn('team_people', 'agent_id', who, 'id, name, team_id, agent_id')])).flat()
  if (people.some(p => p.team_id !== TEAM || !/^robot /i.test(p.name))) throw new Error('Refused: a person on the list is not a robot on CC Test Agency')
  const persons = [...new Set(people.map(p => p.id))]
  const sheets = await inn('call_sheets', 'agent_id', who, 'id, lead_id, policy_id')
  const leads = (await Promise.all([inn('leads', 'id', run.leads, 'id, assigned_rep_id, contact_name'), inn('leads', 'assigned_rep_id', who, 'id, assigned_rep_id, contact_name')])).flat()
  if (leads.some(l => !(who.includes(l.assigned_rep_id) || (!l.assigned_rep_id && /^robot /i.test(l.contact_name || ''))))) throw new Error('Refused: a lead on the list is not a robot\'s')
  const policies = (await Promise.all([inn('policies', 'id', run.policies, 'id, agent_id'), inn('policies', 'agent_id', who, 'id, agent_id')])).flat()
  if (policies.some(p => !who.includes(p.agent_id))) throw new Error('Refused: a client on the list is not a robot\'s')
  const L = [...new Set(leads.map(l => l.id))], P = [...new Set(policies.map(p => p.id))]
  // money rows can't be deleted and must never exist: say so loudly instead of leaving half a robot
  for (const t of ['agent_lead_ledger', 'agent_billing_plans', 'agent_billing_events', 'lead_spend_charges', 'dialer_subscriptions']) if ((await inn(t, 'agent_id', who, 'agent_id')).length) throw new Error(`Stopped: a robot has rows in ${t}. It is off every list but can't be deleted: look at it by hand`)

  await del('call_sheet_health', 'sheet_id', sheets.map(s => s.id))
  await del('call_sheets', 'id', sheets.map(s => s.id))
  await del('team_wins', 'agent_id', who)
  for (const t of ['deedstone_calls', 'call_attempts', 'inbound_events']) await del(t, 'lead_id', L)
  await del('activity_log', 'lead_id', L)
  // a lead and the client it became point at each other
  if (L.length) await must(db.from('leads').update({ client_policy_id: null, booking_id: null }).in('id', L).or('client_policy_id.not.is.null,booking_id.not.is.null'), 'untie leads')
  await del('policies', 'id', P)
  await del('leads', 'id', L)
  // ideas: only one that no real person has a share in
  const mine = [...new Set((await inn('idea_people', 'agent_id', who, 'idea_id')).map(i => i.idea_id))]
  const shared = (await inn('idea_people', 'idea_id', mine, 'idea_id, agent_id')).filter(i => !who.includes(i.agent_id)).map(i => i.idea_id)
  await del('idea_notes', 'agent_id', who); await del('idea_people', 'agent_id', who)
  await del('ideas', 'id', mine.filter(i => !shared.includes(i)))
  for (const [t, c] of [['bug_reports', 'reporter_id'], ['direct_messages', 'sender_id'], ['policy_messages', 'sender_id'], ['team_messages', 'sender_id'], ['activity_log', 'agent_id'], ['activity_log', 'subject_id'], ['activity_log', 'actor_id'], ['activity_log', 'person_id'], ['agent_team_log', 'agent_id']]) await del(t, c, c === 'person_id' ? persons : who)
  const files = await inn('team_path_files', 'person_id', persons, 'path')
  if (files.length) { const { error } = await db.storage.from('recruit-files').remove(files.map(f => f.path)); if (error) throw new Error(`recruit files: ${scrub(error.message)}`) }
  await del('team_people', 'id', persons)
  for (const id of who) { const { error } = await db.auth.admin.deleteUser(id); if (error && error.status !== 404) throw new Error(`delete a robot: ${scrub(error.message)}`) }
  await must(db.from('pending_signups').delete().like('email', `robot.${run.id}.%@notices.ohvara.com`), 'sign-up holds')

  // The Agents page writes its own row for everyone on the team; one written while the robot was leaving has no account on it any more.
  await must(db.from('team_people').delete().eq('team_id', TEAM).is('agent_id', null).like('name', `Robot % ${cap(run.id)}`), 'late rows on the Agents list')

  const ids = [...who, ...run.people.map(p => p.id), ...persons, ...run.team_people, ...L, ...run.leads, ...P, ...run.policies, ...sheets.map(s => s.id), ...mine.filter(i => !shared.includes(i))]
  const left = await leftovers(ids), still = await must(db.from('profiles').select('id').like('email', `robot.${run.id}.%`), 'last look')
  const bad = left.filter(x => x.rows)
  if (still.length || bad.length) throw new Error(`Left behind by run ${run.id}: ${still.length} accounts; ${bad.map(x => `${x.table} ${x.rows} (${x.cols})`).join(', ')}`)
  rmSync(join(RUNS, `${run.id}.json`), { force: true })
  return { accounts: who.length, leads: L.length, clients: P.length, people: persons.length, checked: shape?.length ?? 0, unread: left.filter(x => x.unread).map(x => x.table) }
}

// One robot at a time on this computer. Two at once is four windows, and on Dec 24 that slowed the live database again. Waits its
// turn for up to 20 minutes; a robot that crashed loses its turn.
const TURN = join(RUNS, 'turn')
const alive = pid => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }
export async function takeTurn(ms = 20 * 60e3) {
  mkdirSync(RUNS, { recursive: true })
  for (let end = Date.now() + ms, said = false; ; await sleep(2000)) {
    try { writeFileSync(TURN, String(process.pid), { flag: 'wx' }); process.on('exit', () => rmSync(TURN, { force: true })); break } catch (e) { if (e.code !== 'EEXIST') throw e }
    let pid = 0; try { pid = Number(readFileSync(TURN, 'utf8')) } catch { continue }
    if (pid === process.pid) return
    if (pid && !alive(pid)) { rmSync(TURN, { force: true }); continue }
    if (Date.now() > end) throw new Error('Another robot has been running for 20 minutes')
    if (!said) { said = true; console.log('Another robot is running. Waiting for it to finish.') }
  }
  // and one at a time on the copy, which other builders use too (P1259)
  await copyTurn('the robot tester', { wait: ms })
  setInterval(() => copyTurn('the robot tester', { wait: 0 }).catch(() => {}), 4 * 60e3).unref()
}
export const giveBack = () => free().catch(() => {})

// Anything a crashed run left more than 2 hours ago: from the lists on disk, and from accounts nobody has a list for any more.
export async function sweep({ older = OLD } = {}) {
  await takeTurn()
  const runs = new Map(), before = Date.now() - older
  if (existsSync(RUNS)) for (const f of readdirSync(RUNS).filter(f => /^[a-z]{6}\.json$/.test(f))) { const r = JSON.parse(readFileSync(join(RUNS, f), 'utf8')); if (Date.parse(r.at) < before) runs.set(r.id, r) }
  for (const p of await must(db.from('profiles').select('email, created_at').like('email', 'robot.%@notices.ohvara.com').lt('created_at', new Date(before).toISOString()), 'look for old robots')) {
    const id = EMAIL.exec(p.email)?.[1]
    if (id && !runs.has(id) && !STUCK.has(id)) runs.set(id, { id, at: p.created_at, found: true, ...Object.fromEntries(LISTS.map(k => [k, []])) })
  }
  const done = []
  for (const r of runs.values()) done.push(await cleanup(r).then(x => ({ run: r.id, ...x }), e => ({ run: r.id, error: e.message })))
  return done
}
