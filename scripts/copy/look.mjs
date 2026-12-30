// P1259: the one light look at LIVE after a change has gone there. Everything else is tested on the copy first.
//   npm run copy -- look <agent|leader|va> /agent/leads /agent/clients      add --phone for a 390-wide phone
// It says who it signs in as, and first of all when that account only sees sample info. `agent` needs a made-up agent who leads nothing; with none it opens nothing.
// One made-up account, one window, one page after another, six at most. Anything that would save is refused, even
// the small marks a page leaves by itself, like "seen" or "online", except the four calls in NEEDED. The first answer slower than 2 seconds ends it, so it never piles onto a busy database.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { resolveMode } from '../../src/lib/dataMode.js'
import { COPY, LIVE, read } from './db.mjs'

const HOME = 'https://portal.ohvara.com', SLOW = 2000, MOST = 6
// live's own made-up accounts. The look refuses any account that isn't marked as a made-up one, and it never changes one (see Gotchas, P1224).
//   leader  Casey Rivers: leads CC Test Agency and sees its real pages (P1288).
//   agent   a made-up agent of that team who doesn't lead it and sees real pages. There's none since P1271 looked, and then it says so.
export const WHO = { agent: { plain: true }, leader: { id: '7e570000-0000-4000-8000-000000000002' }, va: { role: 'fulfillment' } }
// P1288: never a look-only account, whatever id is asked for.
export const allowed = p => !!p && !p.ghost && !!(p.is_test || p.is_demo)
// The portal's own rule (src/lib/dataMode.js): a test account sees sample info, always. An admin can pick it.
export const seesSample = p => resolveMode({ profile: p }) === 'sample'
// Of a team's people: made up, still here, not leading anything, and seeing real pages. leads = every id that leads a team.
export const plainAgent = (people, leads) => people.find(p => p.role === 'agent' && p.is_demo && !p.ghost && p.is_active !== false && !p.deleted_at && !seesSample(p) && !leads.includes(p.id)) || null
export const NO_AGENT = "Nothing was opened. Live has no made-up plain agent who sees real pages: CC Test Agency only has Team Leaders. `look leader` opens an agent's pages too, but signed in as a leader, so say that in your note. For a plain agent use the test copy."
// Four calls a page can't open without. They mostly read. What they can write is about the made-up test team only: the test leader's time zone,
// and the Tracker's own tidying of who is on it. "I'm signed in here" is refused on purpose: it would sign Brayden out if he's using the same
// test account right now.
const NEEDED = new Set(['athena_home', 'team_ai_home', 'team_tracker', 'team_tracker_asks'])
const still = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

export async function look(kind, pages, { phone = false, say = console.log } = {}) {
  pages = pages.map(p => `/${p.replace(/^[A-Z]:\/Program Files\/Git/i, '').replace(/^\//, '')}`)   // Git Bash turns /agent into a Windows path
  if (!WHO[kind] || !pages.length || pages.length > MOST || pages.some(p => !/^\/[\w/#?=&.-]*$/.test(p))) throw new Error(`npm run copy -- look <${Object.keys(WHO).join('|')}> /page /page   (${MOST} pages at most, only the ones you changed)`)
  const file = readFileSync(process.env.LOOK_ENV || '../ohvara-dashboard/.env.local', 'utf8'), env = n => new RegExp(`^${n}=(.*)$`, 'm').exec(file)?.[1].trim().replace(/^["']|["']$/g, '')
  const url = `https://${LIVE}.supabase.co`, admin = createClient(url, env('SUPABASE_SERVICE_ROLE'), still)
  const timed = async (what, p) => { const t = Date.now(), r = await p; if (r.error) throw new Error(`${what}: ${r.error.message}`); if (Date.now() - t > SLOW) throw new Error(`Live took ${Date.now() - t} ms for ${what}. Stopped: wait 5 minutes and try again.`); return r.data }
  // everything that can fail comes before signing in, so a session is never left behind on live
  const reads = new Set((await read(COPY, `select proname as n from pg_proc where pronamespace = 'public'::regnamespace and provolatile in ('s', 'i')`)).map(r => r.n))   // asked of the copy: it's the same list
  if (reads.size < 100) throw new Error("Couldn't read the list of calls that only read, so nothing was opened")
  const w = WHO[kind], cols = 'id, email, full_name, role, is_test, is_demo, is_active, data_view, deleted_at, ghost'; let me
  if (w.plain) {
    const teams = (await timed('finding the test team', admin.from('agent_teams').select('id').eq('is_test', true).eq('active', true))).map(t => t.id)
    const on = await timed('finding its people', admin.from('agent_team_members').select('agent_id').in('team_id', teams)), ids = on.map(m => m.agent_id)
    const leads = [...(await timed('finding who leads', admin.from('agent_team_members').select('agent_id').in('agent_id', ids).eq('role', 'leader'))).map(m => m.agent_id), ...(await timed('finding who owns', admin.from('agent_teams').select('leader_id').in('leader_id', ids))).map(t => t.leader_id)]
    me = plainAgent(await timed('finding a plain agent', admin.from('profiles').select(cols).in('id', ids)), leads)
    if (!me) throw new Error(NO_AGENT)
  } else [me] = await timed('finding the test account', w.id ? admin.from('profiles').select(cols).eq('id', w.id) : admin.from('profiles').select(cols).eq('role', w.role).eq('is_test', true).eq('ghost', false).is('deleted_at', null).order('id').limit(1))
  if (!allowed(me)) throw new Error(`There's no made-up ${kind} on live to sign in as`)
  say(seesSample(me) ? `CAREFUL: ${me.full_name} is a test account, so these pages show SAMPLE info, not what's in the database. This look proves the page opens, nothing about real rows.` : `Signing in as ${me.full_name}, who sees real pages.`)
  const { chromium } = await import('playwright'), b = await chromium.launch(); let bad = 0, stop = '', session
  try {
    const link = await timed('a one-time link', admin.auth.admin.generateLink({ type: 'magiclink', email: me.email })), t = Date.now()
    const inn = await createClient(url, env('VITE_SUPABASE_ANON_KEY'), still).auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'email' })
    session = inn.data?.session; if (!session) throw new Error(`Couldn't sign in: ${inn.error?.message}`)
    if (Date.now() - t > SLOW) throw new Error(`Live took ${Date.now() - t} ms to sign in. Stopped: wait 5 minutes and try again.`)
    const ctx = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'America/Chicago' })
    await ctx.addInitScript(([k, s]) => { if (top === window && location.protocol !== 'about:' && !localStorage.getItem(k)) { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(k, s) } }, [`sb-${LIVE}-auth-token`, JSON.stringify(session)])
    const page = await ctx.newPage(), seen = [], begun = new Map(), refused = new Set()
    await ctx.route('**/*', r => {
      const q = r.request(), u = new URL(q.url()), m = q.method(), fn = /\/rest\/v1\/rpc\/(\w+)/.exec(u.pathname)?.[1]
      const fine = ['GET', 'HEAD', 'OPTIONS'].includes(m) || reads.has(fn) || NEEDED.has(fn) || (u.pathname === '/auth/v1/token' && u.searchParams.get('grant_type') === 'refresh_token')
      if (!fine) refused.add(fn || `${m} ${u.pathname.split('/').pop()}`)
      return fine && !stop ? r.continue() : r.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"message":"This look never saves"}' })
    })
    page.on('pageerror', e => seen.push(`crashed: ${e.message.slice(0, 160)}`)); page.on('request', q => begun.set(q, Date.now()))
    page.on('response', r => { const q = r.request(), ms = Date.now() - (begun.get(q) ?? Date.now()), p = new URL(r.url()).pathname; if (r.status() >= 400 && r.status() !== 403) seen.push(`${q.method()} ${p} answered ${r.status()}`); if (r.url().startsWith(url) && ms > SLOW) stop ||= `${p} took ${ms} ms` })
    for (const p of pages) {
      seen.length = 0; refused.clear(); await page.goto(HOME + p, { waitUntil: 'domcontentloaded', timeout: 30e3 }); await page.waitForLoadState('networkidle', { timeout: 12e3 }).catch(() => {}); await page.waitForTimeout(600)
      const got = await page.evaluate(() => ({ at: location.pathname, words: (document.body.innerText || '').replace(/\s+/g, ' ').trim(), main: (document.querySelector('main')?.innerText || '').replace(/\s+/g, ' ').trim(), wide: document.documentElement.scrollWidth - innerWidth }))
      if (got.words.length < 40) seen.push('nearly blank'); if (got.wide > 0) seen.push(`scrolls sideways by ${got.wide}px`)
      say(`${seen.length ? 'BAD' : 'ok '} ${kind} ${p}${got.at === p.split(/[?#]/)[0] ? '' : ` -> ${got.at}`}: ${(got.main || got.words).slice(0, 400)}${seen.length ? `\n     ${seen.join('\n     ')}` : ''}${refused.size ? `\n     not saved: ${[...refused].join(', ')}` : ''}`); bad += seen.length ? 1 : 0
      if (stop) throw new Error(`Live was slow (${stop}). Stopped here: wait 5 minutes and try again. Still slow = write it in Memories and make a card.`)
    }
  } finally { await b.close(); if (session) await admin.auth.admin.signOut(session.access_token, 'local').catch(e => say(`Couldn't sign out again: ${e.message}`)) }
  return bad
}
