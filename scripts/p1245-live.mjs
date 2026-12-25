// P1245 — on live, with one made-up person on CC Test Agency only: a recruit answers from their portal, becomes an agent and answers on
// Overview and in the bell, and their leader (Casey, the test leader) looks. Then everything is taken away again.
//   node scripts/p1245-live.mjs <env file> <step> [shots dir]     steps: make, recruit, agent, walk, leader, clean
// The key stays in the env file: never printed, never in a browser. State (ids only) is kept in .p1245-live.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { linkApi, myPortal, portalApi } from '../src/lib/recruitApi1246.js'

const [ENV, STEP, SHOTS] = process.argv.slice(2), HOME = 'https://portal.ohvara.com', FILE = '.p1245-live.json'
const env = Object.fromEntries(readFileSync(ENV, 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]))
const URL_ = env.VITE_SUPABASE_URL, off = { auth: { persistSession: false, autoRefreshToken: false } }
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE, off), fresh = () => createClient(URL_, env.VITE_SUPABASE_ANON_KEY, off)
const S = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {}, keep = x => writeFileSync(FILE, JSON.stringify(Object.assign(S, x)))
let bad = 0; const ok = (what, pass, more = '') => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'BAD ', what, pass ? '' : more) }
const must = r => { if (r.error) throw new Error(r.error.message); return r.data }
async function signIn(email) { const x = must(await admin.auth.admin.generateLink({ type: 'magiclink', email })), c = fresh(); must(await c.auth.verifyOtp({ token_hash: x.properties.hashed_token, type: 'email' })); return c }
const casey = async () => signIn(must(await admin.from('profiles').select('email').eq('full_name', 'Casey Rivers').eq('is_test', true).single()).email)
const person = async () => must(await admin.from('team_people').select('step, dates, done, confirmed_by, agent_id, out').eq('id', S.id).single())
const EMAIL = 'p1245.walk@notices.ohvara.com', y = new Date(Date.now() - 864e5).toISOString().slice(0, 10)

async function page(b, session, wide, theme, { real = false } = {}) {
  const c = await b.newContext({ viewport: { width: wide, height: wide < 800 ? 844 : 900 }, isMobile: wide < 800, hasTouch: wide < 800, timezoneId: 'America/Chicago' })
  const key = `sb-${new URL(URL_).hostname.split('.')[0]}-auth-token`
  await c.addInitScript(([k, v, t]) => { if (v && !localStorage.getItem(k)) localStorage.setItem(k, v); localStorage.setItem('ohvara-theme', t) }, [key, session && JSON.stringify(session), theme])
  const p = await c.newPage(); p.errs = []; p.setDefaultTimeout(20000); p.on('pageerror', e => p.errs.push(e.message)); p.on('response', r => { if (r.status() >= 500) p.errs.push(`${r.status()} ${r.url().split('?')[0]}`) })
  // the test leader is marked is_test, which shows sample info: this browser drops the mark, so it reads the real rows
  if (real) await p.route('**/rest/v1/profiles?*', async r => { const x = await r.fetch(), t = await x.text(); await r.fulfill({ response: x, body: t.replaceAll('"is_test":true', '"is_test":false') }) })
  return p
}
const shot = (p, n) => (SHOTS ? p.screenshot({ path: join(SHOTS, `live-${n}.png`) }) : null), fits = async (p, w) => ok(`${w}: fits, no crash`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !p.errs.length, p.errs.join(' | '))

if (STEP === 'make') {
  const c = await casey(), r = must(await c.rpc('team_tracker_add', { p_name: 'Pat Testcheck', p_phone: null, p_step: 'studying' })); keep({ id: r.id || r })
  must(await c.rpc('team_tracker_change', { p_id: S.id, p_change: { done: 'course_start', date: '2026-12-15' } })); must(await c.rpc('team_tracker_change', { p_id: S.id, p_change: { done: 'exam_booked', date: `${y}T10:00` } }))
  const t = must(await c.rpc('team_tracker')); ok('the page has the new facts', !!t.own); ok('no way to reach Pat yet', t.own.people[S.id].how === 'none')
  const m = await portalApi(c).send(S.id, EMAIL); ok('portal sent to the test inbox', m.sent !== false)
}
if (STEP === 'recruit') {
  const c = await casey(), b = await chromium.launch(), a = must(await admin.from('team_own_asks').select('ask_key, status, told').eq('person_id', S.id)); console.log(JSON.stringify(a))
  ok('the run asked by itself', a.some(x => x.ask_key.startsWith('result') && x.status === 'open'))
  if (!a.some(x => x.told.length)) must(await admin.rpc('team_own_told', { p_person: S.id, p_key: a[0].ask_key }))   // the email itself goes at the next email hour
  const link = await portalApi(c).copy(S.id), p = await page(b, null, 390, 'light'); await p.goto(`${link}.passed`); await p.waitForSelector('[data-gate]'); await p.click('[data-gate] .tp-primary'); await p.waitForSelector('[data-own-saved]'); await p.waitForTimeout(1200)
  ok('one tap from the link: saved', (await person()).step === 'passed'); await fits(p, 'portal 390'); await shot(p, 'portal-390-light'); await p.click('[data-own-undo]'); await p.waitForTimeout(2500); ok('undo', (await person()).step === 'exam'); await b.close()
}
if (STEP === 'agent') {
  const { PATH } = await import('../src/lib/path1234.js'), c = await casey(), at = new Date().toISOString()
  // every step done, the way a leader would have it, so Pat can become an agent
  must(await admin.from('team_people').update({ step: 'contracting', npn: '20019245', states: ['TX', 'OK', 'FL', 'GA', 'NC', 'OH', 'PA', 'SC', 'TN', 'VA'], training: ['a', 'b', 'c', 'd', 'e', 'f'], dates: { exam_result: 'passed', course_start: '2026-12-01' }, done: Object.fromEntries(PATH.flatMap(i => [i.key, i.tk]).filter(Boolean).map(k => [k, { at, by: 'Casey Rivers' }])) }).eq('id', S.id))
  must(await admin.from('team_path').update({ course: { at, final: 'passed', list: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, end: '2026-12-10' })) }, done: Object.fromEntries([...PATH.map(i => i.key), 'rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'].map(k => [k, { at }])), before: { had: false, at } }).eq('person_id', S.id))
  const l = await portalApi(c).agentLook(S.id); console.log(JSON.stringify(l)); if (l.missing.length || l.dialer) throw new Error('not free or not ready: stop here')
  await portalApi(c).agent(S.id, true); const p = await person(); ok('Pat is an agent', !!p.agent_id); keep({ uid: p.agent_id })
  must(await admin.from('team_path').update({ done: {} }).eq('person_id', S.id)); must(await admin.from('team_people').update({ step: 'exam', npn: null, done: {}, dates: { course_start: '2026-12-15', exam_at: `${y}T10:00` } }).eq('id', S.id))
  must(await admin.from('team_own_asks').delete().eq('person_id', S.id))
}
if (STEP === 'walk') {
  const b = await chromium.launch(), c = await signIn(EMAIL), s = (await c.auth.getSession()).data.session, a = must(await admin.from('team_own_asks').select('ask_key, status, told').eq('person_id', S.id)); console.log(JSON.stringify(a)); ok('asked by the run, once', a.length === 1 && a[0].told.length === 1)
  const card = '[data-next-step]', p = await page(b, s, 1440, 'dark'); await p.goto(`${HOME}/agent`); await p.waitForSelector(card); await p.waitForTimeout(1500); await fits(p, 'overview 1440'); await shot(p, 'overview-1440-dark')
  await p.click(`${card} [data-own-pick="passed"]`); await p.waitForSelector(`${card} [data-own-saved]`); ok('saved from Overview', (await person()).step === 'passed'); await p.click(`${card} [data-own-undo]`); await p.waitForSelector(`${card} [data-own-pick="passed"]`); ok('undo', (await person()).step === 'exam')
  const m = await page(b, s, 390, 'light'); await m.goto(`${HOME}/agent`); await m.waitForSelector(card); await m.waitForTimeout(1200); await fits(m, 'home 390'); await m.click('button[aria-label^="Notifications"]'); await m.waitForSelector('.ow-bell'); await m.waitForTimeout(800); await shot(m, 'bell-390-light'); await m.click('.ow-bell [data-own-pick="passed"]'); await m.waitForSelector('.ow-bell [data-own-saved]'); const q = await person(); ok('saved from the bell, under Pat’s own name', q.step === 'passed' && q.done.exam_passed.by === 'Pat (their page)', JSON.stringify(q)); await fits(m, 'bell 390'); await b.close()
}
if (STEP === 'leader') {
  const c = await casey(), s = (await c.auth.getSession()).data.session, b = await chromium.launch()
  for (const [w, t] of [[1440, 'dark'], [390, 'light']]) {
    const p = await page(b, s, w, t, { real: true }); await p.goto(`${HOME}/agent/team?tab=agents&person=${S.id}`); await p.waitForSelector('[data-own-person]'); await p.waitForTimeout(1500); const x = await p.evaluate(() => document.body.innerText)
    ok(`leader ${w}: Pat says so`, /Pat says/.test(x), x.slice(0, 300)); ok(`leader ${w}: no question`, !(await p.$('.tn-person'))); await fits(p, `leader ${w}`); await shot(p, `person-${w}`)
    await p.goto(`${HOME}/agent/team?tab=agents`); await p.waitForSelector('[data-person]'); await p.waitForTimeout(1200); await fits(p, `list ${w}`); await shot(p, `agents-${w}`)
    if (w === 390) { await p.goto(`${HOME}/agent`); await p.click('button[aria-label^="Notifications"]'); await p.waitForTimeout(1500); ok('leader’s bell: no questions', !(await p.$('.tn-needs'))); await shot(p, 'leader-bell-390') }
  }
  await b.close()
}
if (STEP === 'clean') {
  const c = await casey(); if ((await person()).agent_id) await portalApi(c).agent(S.id, false)
  const r = await signIn(EMAIL); await myPortal(r).deleteMe('DELETE').catch(e => console.log('delete:', e.message)); must(await admin.from('team_people').delete().eq('id', S.id))
  ok('gone', must(await admin.from('team_people').select('id').eq('id', S.id)).length === 0 && must(await admin.from('team_own_asks').select('ask_key').eq('person_id', S.id)).length === 0 && must(await admin.from('team_path').select('person_id').eq('person_id', S.id)).length === 0)
}
void linkApi; process.exit(bad ? 1 : 0)
