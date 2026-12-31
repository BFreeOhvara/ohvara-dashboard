// P1293 — the eight real jobs, done in today's portal and in the new shape, counting clicks. The new one is never more.
//   node scripts/p1293/jobs.mjs <today: http://localhost:5301> <the new one: http://localhost:5302>
// Each path starts on Overview and ends when the job is really done or its form is open (done(), read from the page). For today's, every path that's
// shorter than the new one is tried too (every button on Overview), so a quicker way that's missed here would show. Pointing isn't a click.
import { chromium } from 'playwright'

const [, , WAS = 'http://localhost:5301', NOW = 'http://localhost:5302'] = process.argv
const AGENT = 'teammember=house&pay=on&eterna=on', LEADER = 'agency=house&pay=on&eterna=on'
const title = t => `[...document.querySelectorAll('[role=dialog]')].filter(e => e.getClientRects().length).some(e => ${t}.test(e.getAttribute('aria-label') || '') || [...e.querySelectorAll('h1,h2,h3')].some(h => ${t}.test(h.textContent)))`
const has = t => `${t}.test(document.body.innerText.replace(/\\s+/g, ' '))`
// [job, who, done (in the page), today: computer, phone, the new one: computer, phone]. A step: /name/ of a button or link · 'css' · ['point', step]
const JOBS = [
  ['Start calling', AGENT, `[...document.querySelectorAll('button')].some(b => b.getClientRects().length && /^Stop dialing$/.test(b.textContent.trim()))`,
    [/^Dialer$/, /^Start dialing/], [/Dialer hours left/, /^Start dialing/], ['[data-act=call]', '[data-start-calling]'], ['[data-act=call]', '[data-start-calling]']],
  ['Call back a hot lead', AGENT, title('/Calling your phone/'),
    [/^Leads/, /^Hot leads/, /^Call$/], [/hot leads this week/, /^Call$/], ['[data-kind=hot] .nw-row-e button'], ['[data-kind=hot] .nw-row-e button']],
  ['Mark a sale', AGENT, title('/Submit a deal|Sold|Mark/') + ` || ${has('/Finish the deal/')}`,
    [/^Mark result$/, /^Sold/], [/^Sold$/], [['point', '[data-mark]'], '[data-kind=result] [data-result=sold]'], ['[data-kind=result] [data-result=sold]']],
  ['Submit a deal', AGENT, title('/Submit a deal/'), [/^Submit a deal$/], [/^Submit a deal$/], [/^Submit a deal$/], [/^Submit a deal$/]],
  ['See why a policy is stuck', AGENT, has('/Ann Lee/') + ` && ${has('/payment[^.]{0,40}(didn.t go through|missed)|missed[^.]{0,40}payment/i')}`,
    [/^Clients$/, /Ann Lee/], [/^Account/], [], []],
  ['See what next Friday pays', AGENT, `[...document.querySelectorAll('button')].some(b => b.getClientRects().length && /^\\w+day, .*: \\$[\\d,.]+ estimated/.test(b.getAttribute('aria-label') || ''))`,
    [/^Pay$/], [/^Account/, /^Pay /], ['a[data-tab="pay"]'], [/^Pay$/]],
  ['Find an agent who’s off track', LEADER, title('/./') + ` && ${has('/Who’s handling/')} && ${has('/Off Track/i')}`,
    [/^Team$/, /Off Track:/], [/^Account/, /^Team /, /Off Track:/], ['[data-team-card] .nw-cover'], ['[data-team-card] .nw-cover']],
  ['Book somebody', AGENT, title('/Book a call/'), [/^Book a call$/], [/^Calendar$/, /^Book a call$/], [['point', '[data-act=create]'], '[data-row=book]'], ['[data-act=create]', '[data-row=book]']],
]
const pick = src => {
  const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden', name = e => (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim()
  const free = e => { e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (e.contains(t) || t.closest('a,button,label') === e || (t.getAttribute('aria-hidden') === 'true' && e.parentElement.contains(t))) }
  const all = src.css ? [...document.querySelectorAll(src.css)] : [...document.querySelectorAll('a,button,[role=tab],[role=button],[role=menuitem]')].filter(e => new RegExp(src.re, src.f).test(name(e)) && !e.closest('[data-strip]'))
  const see = all.filter(vis), top = [...document.querySelectorAll('[role=dialog],[role=menu]')].filter(vis).at(-1)
  return (top && see.filter(e => top.contains(e)).find(free)) || see.find(free) || null
}
const spec = s => (s instanceof RegExp ? { re: s.source, f: s.flags } : { css: s })
const browser = await chromium.launch(), out = [], bad = []
async function open(base, who, phone, look, from = '/') {
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' }), page = await ctx.newPage()
  await page.goto(`${base}/template${from}?${look ? 'look=new&' : ''}${who}`, { waitUntil: 'load' }); await page.waitForFunction(() => document.querySelectorAll('main button, main a, .ma-viewport button').length > 12, null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(900)
  return page
}
const until = async (page, done, ms = 2500) => { const t = Date.now(); while (Date.now() - t < ms) { if (await page.evaluate(done).catch(() => false)) return true; await page.waitForTimeout(120) } return false }
async function walk(base, who, phone, look, steps, done, from) {
  const page = await open(base, who, phone, look, from); let n = 0
  try {
    if (await page.evaluate(done)) return 0 // it's right there on Overview
    if (!steps.length) return 'not there'
    for (const s of steps) {
      const point = Array.isArray(s), one = spec(point ? s[1] : s); let el = null
      for (let i = 0; i < 25 && !el; i++) { el = (await page.evaluateHandle(pick, one)).asElement(); if (!el) await page.waitForTimeout(160) }
      if (!el) return `no ${point ? s[1] : s} after ${n}`
      if (point) { await el.hover(); await page.waitForTimeout(420); continue }
      if (phone) await el.tap({ timeout: 5000 }); else await el.click({ timeout: 5000 })
      n++; if (await until(page, done, s === steps.at(-1) ? 3500 : 700)) return n
    }
    return `not done after ${n}`
  } catch (e) { return `stuck: ${e.message.split('\n')[0].slice(0, 90)}` } finally { await page.context().close() }
}
// Is there a one-click way in today's that the steps above miss? Clicks everything on Overview, one page each.
async function oneClick(base, who, phone, done) {
  const page = await open(base, who, phone, false), n = await page.evaluate(() => { const l = [...document.querySelectorAll('a,button')].filter(e => e.getClientRects().length && !e.closest('[data-strip]')); l.forEach((e, i) => e.setAttribute('data-n', i)); return l.length }); await page.context().close()
  let i = 0, hit = null
  await Promise.all([0, 1, 2].map(async () => { while (i < n && !hit) { const k = i++, p = await open(base, who, phone, false); try { await p.evaluate(x => [...document.querySelectorAll('a,button')].filter(e => e.getClientRects().length && !e.closest('[data-strip]'))[x]?.click(), k); if (await until(p, done, 900)) hit = k } catch { /* it left the page */ } finally { await p.context().close() } } }))
  return hit
}
const only = process.env.JOB && new RegExp(process.env.JOB, 'i')
for (const [job, who, done, a, b, c, d] of JOBS) {
  if (only && !only.test(job)) continue
  const [wd, wp, nd, np] = await Promise.all([walk(WAS, who, false, false, a, done), b ? walk(WAS, who, true, false, b, done) : 'no way', walk(NOW, who, false, true, c, done), walk(NOW, who, true, true, d, done)])
  const row = { job, wd, wp, nd, np }; out.push(row)
  for (const [w, n, on] of [[wd, nd, 'computer'], [wp, np, 'phone']]) {
    if (typeof n !== 'number') bad.push(`${job}, ${on}: the new one: ${n}`)
    else if (typeof w !== 'number' && w !== 'no way') bad.push(`${job}, ${on}: today: ${w}`)
    else if (typeof w === 'number' && n > w) bad.push(`${job}, ${on}: ${n} clicks, today ${w}`)
    else if (process.env.DEEP && n > 1) { const hit = await oneClick(WAS, who, on === 'phone', done); if (hit != null) bad.push(`${job}, ${on}: ${n} clicks, but today has a one-click way (#${hit})`) }
  }
  console.log(`${job.padEnd(32)} computer ${wd} → ${nd}   phone ${wp} → ${np}`)
}
// Anything daily is two clicks at most from anywhere: the same three, from pages that have nothing to do with them.
const done = Object.fromEntries(JOBS.map(j => [j[0], j[2]])), home = 'a[data-tab="overview"]'
const FAR = [['Start calling', ['[data-act=call]', '[data-start-calling]']], ['Mark a sale', [home, ['point', '[data-mark]'], '[data-kind=result] [data-result=sold]'], [home, '[data-kind=result] [data-result=sold]']], ['Submit a deal', [['point', '[data-act=create]'], '[data-row=deal]'], ['[data-act=create]', '[data-row=deal]']]]
if (!only) for (const from of ['/settings', '/clients/sample-client-7', '/messages']) for (const phone of [false, true]) {
  const got = await Promise.all(FAR.map(([job, desk, mob]) => walk(NOW, AGENT, phone, true, phone && mob ? mob : desk, done[job], from)))
  got.forEach((n, i) => { if (typeof n !== 'number' || n > 2) bad.push(`${FAR[i][0]} from ${from}, ${phone ? 'phone' : 'computer'}: ${n}`) }); console.log(`from ${from.padEnd(26)} ${phone ? 'phone   ' : 'computer'} ${FAR.map(([job], i) => `${job} ${got[i]}`).join('   ')}`)
}
console.log(bad.length ? bad.map(x => `!! ${x}`).join('\n') : 'All good: never more clicks'); await browser.close(); process.exitCode = bad.length ? 1 : 0
