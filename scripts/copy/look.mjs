// P1259: the one light look at LIVE after a change has gone there. Everything else is tested on the copy first.
//   npm run copy -- look <agent|leader|va> /agent/leads /agent/clients      add --phone for a 390-wide phone
// One made-up account, one window, one page after another, six at most. Anything that would save is refused, even
// the small marks a page leaves by itself, like "seen" or "online", except the four calls in NEEDED. The first answer slower than 2 seconds ends it, so it never piles onto a busy database.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { COPY, LIVE, read } from './db.mjs'

const HOME = 'https://portal.ohvara.com', SLOW = 2000, MOST = 6
// live's own made-up accounts. The look refuses any account that isn't marked as a test one.
const WHO = { agent: { id: '3f2b2df7-40b1-4921-80e2-09981c819642' }, leader: { id: '7e570000-0000-4000-8000-000000000002' }, va: { role: 'fulfillment' } }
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
  const w = WHO[kind], [me] = await timed('finding the test account', w.id ? admin.from('profiles').select('id, email, is_test, is_demo').eq('id', w.id) : admin.from('profiles').select('id, email, is_test, is_demo').eq('role', w.role).eq('is_test', true).is('deleted_at', null).limit(1))
  if (!me || !(me.is_test || me.is_demo)) throw new Error(`There's no made-up ${kind} on live to sign in as`)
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
      const got = await page.evaluate(() => ({ at: location.pathname, words: (document.body.innerText || '').replace(/\s+/g, ' ').trim(), wide: document.documentElement.scrollWidth - innerWidth }))
      if (got.words.length < 40) seen.push('nearly blank'); if (got.wide > 0) seen.push(`scrolls sideways by ${got.wide}px`)
      say(`${seen.length ? 'BAD' : 'ok '} ${kind} ${p}${got.at === p.split(/[?#]/)[0] ? '' : ` -> ${got.at}`}: ${got.words.slice(0, 110)}${seen.length ? `\n     ${seen.join('\n     ')}` : ''}${refused.size ? `\n     not saved: ${[...refused].join(', ')}` : ''}`); bad += seen.length ? 1 : 0
      if (stop) throw new Error(`Live was slow (${stop}). Stopped here: wait 5 minutes and try again. Still slow = write it in Memories and make a card.`)
    }
  } finally { await b.close(); if (session) await admin.auth.admin.signOut(session.access_token, 'local').catch(e => say(`Couldn't sign out again: ${e.message}`)) }
  return bad
}
