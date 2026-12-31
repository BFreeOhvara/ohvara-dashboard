// P1293 — everything there is today: opens every page, tab, menu and pop-up of today's sample (/template), as an agent, a Team Leader and a
// recruit, on a computer and a phone, by clicking every link, tab and button once, and writes down what's on each one. prove.mjs then checks
// that all of it is on the list (list.mjs) and has a home in the new version.
//   node scripts/p1293/today.mjs [http://localhost:5301] [agent] [desk] [out.json]
// LOOK=new does the same for the new version, so prove.mjs can hold one next to the other. SERVICING=on turns its one switch on.
// ONLY=/leads,/clients keeps it to those pages (the frame's own buttons only with /), so parts can run next to each other (parts.mjs).
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { plain } from './plain.mjs'

const [, , BASE = 'http://localhost:5301', WHO = 'agent', ON = 'desk', OUT = `today-${WHO}-${ON}.json`] = process.argv
const NEW = process.env.LOOK === 'new', Q = NEW ? `look=new${process.env.SERVICING ? '&servicing=on' : ''}&` : '', T = NEW ? '' : '&pay=on&a1235=closed&eterna=on'
const START = { agent: [`/template?${Q}teammember=house${T}`], leader: [`/template?${Q}agency=house${T}`], recruit: ['first', 'day5', 'failed', 'license', 'almost', 'ready', 'old'].map(r => `/template/recruit/${r}/today${NEW ? `?${Q}teammember=house` : ''}`) }[WHO]
const ONLY = process.env.ONLY?.split(',') || null, HERE = ONLY && WHO !== 'recruit' ? ONLY.map(o => START[0].replace('/template', `/template${o === '/' ? '' : o}`)) : START
if (NEW && ONLY?.includes('/clients')) HERE.push(...['sample-client-3', 'sample-client-4', 'sample-client-13', 'sample-client-22', 'sample-client-21', 'sd-1', 'sd-2'].map(id => START[0].replace('/template', `/template/clients/${id}`)))
const mine = at => !ONLY || ONLY.some(o => (o === '/' ? /^\/(\?|$)/.test(at) : at === o || at.startsWith(`${o}/`) || at.startsWith(`${o}?`)))
const SIZE = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }[ON]
const AT_ONCE = Number(process.env.N || 6), LIMIT = Number(process.env.SECONDS || 60) * 1000, KEEP = ['look', 'servicing', 'teammember', 'agency', 'eterna', 'pay', 'a1235']

const read = () => {
  const POPS = '.fx-layer:not(.is-leaving), .tp-layer:not(.is-leaving), .cs, .a35, [role="dialog"], .ma-sheet:not(.is-leaving), .ma-layer:not(.is-leaving)'
  const FRAME = 'header.tp-top, .tp-rail, .fx-rail, .fx-brand, .ma-tabbar, .tp-phone-top, .nw-top, .nw-rail, .nw-bar'
  const seen = e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest('.sr-only,[inert],[aria-hidden="true"]') }
  const tidy = s => (s || '').replace(/\s+/g, ' ').trim(), name = e => tidy(e.getAttribute('aria-label') || e.innerText || e.placeholder || e.title || e.querySelector('[aria-label]')?.getAttribute('aria-label') || e.querySelector('img[alt]')?.alt)
  const pop = [...document.querySelectorAll(POPS)].filter(seen).pop(), root = pop || [...document.querySelectorAll('.ma-layer-r')].filter(seen).pop() || document.querySelector('#root')   // today's phone: a page opened from another one lies on top of it
  const box = pop && (pop.matches('[role="dialog"]') ? pop : pop.querySelector('[role="dialog"], [role="menu"], section') || pop)
  const all = [...root.querySelectorAll('button, a[href], summary, [role="button"], [role="menuitem"]')].filter(e => seen(e) && !e.closest('[data-strip]') && !e.parentElement?.closest('button, a[href]'))
  window.__all = all
  return {
    pop: box ? tidy(box.getAttribute('aria-label') || box.querySelector('h1,h2,h3')?.innerText || 'pop-up') : null,
    title: tidy(document.querySelector('h1')?.innerText),
    heads: [...root.querySelectorAll('h2, h3, h4, [data-ask] > dt')].filter(seen).map(e => tidy(e.innerText).slice(0, 80)),
    cards: [...root.querySelectorAll('section[aria-label], article[aria-label], [role="region"][aria-label], ul[aria-label], ol[aria-label]')].filter(seen).map(name),
    fields: [...root.querySelectorAll('input, select, textarea, [role="combobox"], [role="switch"]')].filter(seen).map(e => tidy(e.getAttribute('aria-label') || e.closest('label')?.innerText || e.placeholder || e.name).slice(0, 80)),
    all: all.map((e, i) => ({ i, name: name(e).slice(0, 110), text: tidy(e.innerText).slice(0, 110), tag: e.tagName, href: e.tagName === 'A' ? e.href : null, tab: e.getAttribute('role') === 'tab', frame: !pop && !!e.closest(FRAME), off: !!e.disabled || e.matches('.tp-scrim, .fx-scrim'), danger: /sign out|delete my account/i.test(name(e)) })),
  }
}
// Today's links drop who the sample person is, so it's put back: a Team Leader's walk stays a Team Leader's.
const full = href => { const u = new URL(href); for (const [k, v] of new URLSearchParams(START[0].split('?')[1] || '')) if (!u.searchParams.has(k)) u.searchParams.set(k, v); return u.href }
const spot = href => { const u = new URL(href), q = u.searchParams; for (const k of KEEP) q.delete(k); q.sort(); return u.pathname.replace(/^\/template\/?/, '/').replace(/^\/(leads|clients)\/[^/]+$/, '/$1/:id').replace(/^\/recruit\/[^/]+/, '/recruit/:who') + (String(q) ? `?${String(q).replace(/\b(person|who|lead|recruit|client)=[^&]+/g, '$1=:id')}` : '') }

// A row about a person is one thing, whoever it's about: rows are named by where they go.
const say = x => { const n = plain(x.name), to = x.href?.startsWith(BASE) ? spot(x.href) : null; if (to && /:(id|who)/.test(to)) return `row to ${to.split('?')[0]}`; return `${x.tag === 'A' ? 'link' : x.tab ? 'tab' : 'button'} ${n.length > 64 ? `${n.slice(0, 44)}…` : n}` }
const browser = await chromium.launch(), t0 = Date.now(), late = () => Date.now() - t0 > LIMIT, found = new Map(), seen = new Set(), todo = HERE.map(s => ({ from: BASE + s, way: [] })), notes = []
let busy = 0, clicks = 0, left = 0
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  const ctx = await browser.newContext({ viewport: SIZE, reducedMotion: 'reduce', isMobile: ON === 'phone', hasTouch: ON === 'phone' })
  await ctx.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear() } catch { /* no storage */ } window.open = () => null })
  const p = await ctx.newPage(); p.on('dialog', d => d.dismiss().catch(() => {}))
  const calm = async () => { await p.evaluate(() => new Promise(done => { const idle = n => (n ? requestIdleCallback(() => idle(n - 1), { timeout: 700 }) : done()); idle(3) })).catch(() => {}); await p.waitForFunction(() => (document.querySelector('#root')?.innerText || '').length > 60 && ((document.querySelector('.ma-layer-r:last-of-type, main, .ma-viewport')?.innerText || '').trim().length > 40 || /\/recruit\//.test(location.pathname)) && !document.querySelector('.lw') && document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 2500 }).catch(() => {}); for (let n = -1, same = 0, k = 0; same < 2 && k < 14; k++) { const c = await p.evaluate(() => document.querySelectorAll('button, a[href], input, h2, h3').length).catch(() => -2); same = c === n ? same + 1 : 0; n = c; await p.waitForTimeout(60) } }
  for (;;) {
    if (late()) { left += todo.length; todo.length = 0; break }
    const t = todo.shift()
    if (!t) { if (!busy) break; await p.waitForTimeout(60); continue }
    busy++
    try {
      await p.goto(t.from); await calm()
      for (const i of t.way) { for (let n = 0; n < 40; n++) { await p.evaluate(read); if (await p.evaluate(k => window.__all.length > k, i)) break; await p.waitForTimeout(100) } await p.evaluate(n => window.__all[n].setAttribute('data-go', '1'), i); await p.locator('[data-go="1"]').first()[ON === 'phone' ? 'tap' : 'click']({ timeout: 1500 }); clicks++; await calm(); await p.evaluate(() => document.querySelectorAll('[data-go]').forEach(e => e.removeAttribute('data-go'))).catch(() => {}) }
      if (!p.url().startsWith(BASE)) { busy--; continue }
      const v = await p.evaluate(read), at = spot(p.url()), where = v.pop ? `${t.frame ? 'frame' : at.split('?')[0]} » ${plain(v.pop)}` : t.tab ? `${at} [${t.tab}]` : at
      const was = found.get(where) || { where, page: at, pop: v.pop ? plain(v.pop) : null, title: v.title, things: [] }
      const things = [...v.heads.map(x => `h ${plain(x)}`), ...v.cards.map(x => `card ${plain(x)}`), ...v.fields.map(x => `field ${plain(x)}`), ...v.all.filter(x => x.name && !x.frame).map(say)]
      if (v.all.some(x => x.frame)) { const f = found.get('frame') || { where: 'frame', page: 'frame', pop: null, title: '', things: [] }; f.things = [...new Set([...f.things, ...v.all.filter(x => x.frame && x.name).map(say)])]; found.set('frame', f) }
      const fresh = !found.has(where); was.things = [...new Set([...was.things, ...things])]; found.set(where, was)
      if (!fresh && t.way.length) { busy--; continue }
      const moved = t.way.length && spot(p.url()) !== spot(t.from), from = moved && !v.pop ? full(p.url()) : t.from, way = moved && !v.pop ? [] : t.way
      if (way.length < 3 && (v.pop || mine(at))) for (const x of v.all) {
        if (x.off || x.danger || !x.name || (ONLY && x.frame && !ONLY.includes('/'))) continue
        if (ONLY && x.href?.startsWith(`${BASE}/template`) && !mine(spot(x.href))) continue
        const k = x.href ? (x.href.startsWith(`${BASE}/template`) ? `to ${spot(x.href)}` : null) : `${x.frame ? 'frame' : v.pop ? where : at.split('?')[0]} | ${say(x)}`
        if (!k || seen.has(k)) continue
        seen.add(k)
        if (x.href && !way.length) todo.push({ from: full(x.href), way: [] }); else todo.push({ from, way: [...way, x.i], tab: x.tab ? plain(x.name) : null, frame: x.frame || t.frame })
      }
    } catch (e) { notes.push(`${spot(t.from)} ${t.way.join('>')}: ${e.message.split('\n')[0].slice(0, 80)}`) }
    busy--
  }
  await ctx.close()
}))
await browser.close()
const list = [...found.values()].sort((a, b) => a.where.localeCompare(b.where))
writeFileSync(OUT, JSON.stringify(list, null, 1))
console.log(`${WHO} ${ON} ${process.env.ONLY || 'all'}: ${list.length} places, ${new Set(list.flatMap(x => x.things.map(t => `${x.where}|${t}`))).size} things, ${clicks} clicks, ${notes.length} didn't open, ${left} left, ${Math.round((Date.now() - t0) / 1000)} s`)
if (process.env.NOTES) console.log(notes.slice(0, 40).join('\n'))
