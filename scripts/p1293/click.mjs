// P1293 — clicks every link and every tab of the new sample, as an agent, a Team Leader and a recruit, on a computer and a phone, then presses
// Back. After each one: still ?look=new, still the same person, a page with something on it, nothing broken. On every page it also counts the
// blue buttons (one at most), the rows of tabs (one at most), sideways scrolling, words that belong to Servicing, and everything you can press
// that something else covers.
//   node scripts/p1293/click.mjs [http://localhost:5302] [agent,leader,recruit] [desk,phone]      LIST=1 prints every page
import { chromium } from 'playwright'

const [, , BASE = 'http://localhost:5302', WHO = 'agent,leader,recruit', ON = 'desk,phone'] = process.argv
const START = { agent: '/template?look=new&teammember=house', leader: '/template?look=new&agency=house', recruit: '/template/recruit/day5/today?look=new&teammember=house' }
const RECRUITS = ['first', 'day1', 'day5', 'behind', 'chapters', 'practice', 'failed', 'license', 'almost', 'ready', 'old'] // every point a recruit can be at
const SIZE = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
const AT_ONCE = Number(process.env.N || 3), LIMIT = Number(process.env.SECONDS || 60) * 1000 // stops by itself and says what's left

// On the page: what's there to see.
const look = () => {
  const strip = '[data-strip]', seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !e.closest(`.sr-only,[inert],[aria-hidden="true"],${strip}`) && r.right > 0 && r.left < innerWidth }
  const probe = document.createElement('i'); document.body.append(probe)
  const blues = new Set(['--sh-acc', '--sh-acc-hover'].map(v => { probe.style.background = `var(${v})`; return getComputedStyle(probe).backgroundColor })); probe.remove()
  const over = [...document.querySelectorAll('.fx-layer:not(.is-leaving), .tp-layer:not(.is-leaving), .cs, .a35, [role="dialog"]')].pop(), words = (document.querySelector('#root') || document.body).innerText
  // Would a finger land on it? Everything you can press, brought to the middle of the screen, has to be what's really there at its own center.
  const back = [scrollX, scrollY], name = e => (e.getAttribute('aria-label') || e.innerText || e.placeholder || e.type || '').trim().replace(/\s+/g, ' ').slice(0, 40)
  const under = [...(over || document).querySelectorAll('button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="menuitem"], [role="switch"]')].filter(e => seen(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !e.matches('.fx-scrim, .tp-scrim')).map(e => {
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }); const r = [...e.getClientRects()].find(x => x.width > 2 && x.height > 2), x = r && r.left + r.width / 2, y = r && r.top + r.height / 2
    if (!r || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null
    const t = document.elementFromPoint(x, y); return !t || e.contains(t) || (e.matches('.nw-cover') && e.parentElement.contains(t)) || t.closest('label')?.control === e || t.closest(`${strip}, [role="status"], [role="alert"], [aria-live]`) ? null : `${name(e)} is under ${name(t) || t.className || t.tagName}`
  }).filter(Boolean)
  scrollTo(...back)
  const blue = [...document.querySelectorAll('button, a, [role="button"]')].filter(e => seen(e) && !e.closest('.nw-top, .nw-bar, .nw-rail, .nw-sheet, .st96') && blues.has(getComputedStyle(e).backgroundColor) && !e.disabled && !e.matches('[role="tab"],[role="switch"],[aria-pressed],[aria-checked],[aria-current]'))
  return {
    title: (document.querySelector('h1')?.innerText || '').replace(/\s+/g, ' '), chars: words.replace(/\s+/g, '').length - (document.querySelector(strip)?.innerText || '').replace(/\s+/g, '').length, over: !!over,
    under: [...new Set(under)].slice(0, 6),
    inPop: over ? blue.filter(e => over.contains(e)).map(e => (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)) : [],
    blue: blue.map(e => (e.innerText || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)),
    rows: [...document.querySelectorAll('[role="tablist"]')].filter(e => seen(e) && e.getAttribute('aria-label') !== 'Theme' && e.getAttribute('aria-label') !== 'Whose pay').map(e => e.getAttribute('aria-label') || '?') /* Theme: a choice in a setting */,
    wide: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth,
    ours: [...new Set(words.match(/\b(servicing|fulfillment|packet check|hand-?off|our team (?:is on|will|has|makes|updated|moves?|calls|catches|keeps|checks|uses|kept|saved)|the team (?:kept|makes|updated|moves|saved|calls|will|books)|welcome call|review call|something changed at your agency|is this right\?)/gi) || [])],
    links: [...document.querySelectorAll('a[href]')].filter(e => seen(e) && !/^(tel|sms|mailto):/.test(e.getAttribute('href'))).map(e => ({ raw: e.getAttribute('href'), href: e.href })),
    opens: [...document.querySelectorAll('[aria-haspopup]:not(input):not([aria-haspopup="listbox"])')].filter(e => seen(e) && !e.closest('.fx-layer')).map(e => ({ frame: !!e.closest('.nw-top, .nw-bar, .nw-rail'), name: (e.getAttribute('aria-label') || e.innerText || '').trim().replace(/\s+/g, ' ') })),
    items: [...document.querySelectorAll('.fx-layer:not(.is-leaving) [role="menuitem"]')].filter(seen).map(e => e.innerText.trim().split('\n')[0]),
    tabs: [...document.querySelectorAll('button[role="tab"]:not([disabled]):not([aria-haspopup]), .r46-tabs button, .r46-menu button')].filter(seen).map(e => ({ row: e.closest('[role="tablist"]')?.getAttribute('aria-label') || e.closest('.r46-tabs, .r46-menu')?.className.split(' ').pop() || '', name: (e.innerText || e.getAttribute('aria-label') || '').trim().split('\n')[0] })),
  }
}
// One of each kind of page: every lead's page is the same page.
const key = href => { const u = new URL(href), q = u.searchParams; for (const k of ['look', 'teammember', 'agency', 'eterna']) q.delete(k); q.sort(); return u.pathname.replace(/^\/template\/?/, '/').replace(/^\/(leads|clients)\/[^/]+$/, '/$1/:id') + (String(q) ? `?${String(q).replace(/\b(person|who|lead)=[^&]+/, '$1=:id')}` : '') }

const browser = await chromium.launch(), bad = [], pages = [], t0 = Date.now(), late = () => Date.now() - t0 > LIMIT
let clicks = 0, backs = 0, left = 0
async function walk(who, on) {
  const start = BASE + START[who], person = new URL(start).searchParams, say = (at, what) => bad.push(`${who} ${on} ${at}: ${what}`)
  const kept = url => { const q = new URL(url).searchParams; return q.get('look') === 'new' && ['teammember', 'agency'].every(k => q.get(k) === person.get(k)) }
  const ours = href => { const u = new URL(href); return u.origin === new URL(BASE).origin && u.pathname.startsWith('/template') }
  const calm = p => p.evaluate(() => new Promise(done => { const idle = n => (n ? requestIdleCallback(() => idle(n - 1), { timeout: 700 }) : done()); idle(3) })) // the page has nothing left to draw
  const wait = async p => { await p.waitForLoadState('load'); await calm(p).catch(() => {}); await p.waitForFunction(() => (document.querySelector('#root')?.innerText || '').replace(/\s+/g, '').length > 105 && (!document.querySelector('.tp-app') || document.querySelector('.tp-app.is-anim')) && still(), null, { timeout: 4000 }).catch(() => {}); await p.waitForTimeout(50) }
  const read = async (p, at) => {
    const v = await p.evaluate(look); pages.push({ who, on, at, ...v })
    if (!kept(p.url())) say(at, `lost the version: ${p.url()}`)
    if (v.chars < 50) say(at, 'nothing on it')
    if (v.wide > 1) say(at, `${v.wide} px too wide`)
    if (!v.over && v.blue.length > 1) say(at, `${v.blue.length} blue buttons: ${v.blue.join(' · ')}`)
    if (v.inPop.length > 1) say(at, `${v.inPop.length} blue buttons in the pop-up: ${v.inPop.join(' · ')}`)
    if (!v.over && v.rows.length > 1) say(at, `${v.rows.length} rows of tabs: ${v.rows.join(' · ')}`)
    if (v.under.length) say(at, `can’t be pressed: ${v.under.join(' · ')}`)
    if (v.ours.length) say(at, `Servicing words: ${v.ours.join(', ')}`)
    return v
  }
  // The things to click: each one once, wherever it's first seen. What's found behind a click is added.
  const starts = who === 'recruit' ? RECRUITS.map(r => start.replace('day5', r)) : [start]
  const seen = new Set(starts.map(key)), todo = starts.map(from => ({ from, at: key(from), first: true }))
  let busy = 0
  const add = (k, t) => { if (!seen.has(k)) { seen.add(k); todo.push({ ...t, k }) } }
  const gather = (v, here, at, opener) => {
    const path = new URL(here).pathname
    if (!opener) {
      if (v.over) return
      const spot = row => (row.startsWith('r46') ? path.split('/').slice(0, 4).join('/') : path) // a recruit's steps are the same list on every step
      for (const t of v.tabs) add(`${spot(t.row)} [${t.row}: ${t.name}]`, { from: here, at, tab: t.name })
      for (const o of v.opens) add(o.frame || o.name.startsWith('Your account') ? `(${o.name})` : `${path} (${o.name})`, { from: here, at, opens: o.name })
    }
    for (const t of v.items) add(`${opener ? opener.k : at} > ${t}`, { from: here, at, open: opener?.opens, item: t })
    for (const { raw, href } of v.items.length ? [] : v.links) {
      if (!ours(href)) continue
      if (!kept(href) && !(who === 'recruit' && !href.includes('/recruit/'))) { const m = `a link without the version: ${href}`; if (!bad.some(x => x.endsWith(m))) say(at, m) }
      add(key(href), { from: here, at, open: opener?.opens, raw })
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    // each has its own browser, emptied before every load: a page that remembers what you picked doesn't change what the next click finds
    const ctx = await browser.newContext({ viewport: SIZE[on], reducedMotion: 'reduce', isMobile: on === 'phone', hasTouch: on === 'phone' })
    await ctx.addInitScript(() => { window.still = () => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity) }) // everything has faded in
    await ctx.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear() } catch { /* a page with no storage */ } })
    const p = await ctx.newPage(); let at = '', touched = false // touched: something here was changed without changing the address
    p.on('pageerror', e => say(at, `broke: ${e.message.slice(0, 120)}`))
    p.on('console', m => { if (m.type() === 'error' && !/favicon|404|Failed to load resource/.test(m.text())) say(at, `console: ${m.text().slice(0, 140)}`) })
    const popped = () => p.evaluate(() => !!document.querySelector('.fx-layer:not(.is-leaving), .tp-layer:not(.is-leaving), .cs, .a35, [role="dialog"]'))
    const hit = on === 'phone' ? 'tap' : 'click' // a finger, not a mouse
    const press = name => p.locator('[aria-haspopup]:visible').and(p.getByLabel(name, { exact: true }).or(p.getByRole('button', { name, exact: true })).or(p.getByRole('link', { name, exact: true }))).first()[hit]({ timeout: 2000 })
    for (;;) {
      if (late()) { left += todo.length; todo.length = 0; break }
      const i = Math.max(0, todo.findIndex(t => t.from === p.url())), [t] = todo.splice(i, 1)
      if (!t) { if (!busy) break; await p.waitForTimeout(80); continue }
      busy++; at = t.at
      try {
        if (touched || p.url() !== t.from || await popped()) { await p.goto(t.from); await wait(p); touched = false }
        if (t.first) gather(await read(p, at), p.url(), at)
        else if (t.opens) { at = t.k; await press(t.opens); clicks++; await p.waitForTimeout(300); gather(await read(p, at), t.from, at, t) }
        else {
          if (t.open) { await press(t.open); await p.waitForTimeout(260) }
          const el = t.tab ? p.locator('button[role="tab"]:not([disabled]):visible, .r46-tabs button:visible, .r46-menu button:visible').filter({ hasText: t.tab }) : t.item ? p.locator('.fx-layer [role="menuitem"]:visible').filter({ hasText: t.item }) : p.locator(`a[href="${t.raw.replace(/"/g, '\\"')}"]:visible`)
          at = t.k; await el.first()[hit]({ timeout: 2000 }); clicks++; await wait(p)
          const v = await read(p, at), now = p.url()
          if (now !== t.from) { seen.add(key(now)); gather(v, now, key(now)); await p.goBack(); backs++; await wait(p); if (!kept(p.url())) say(at, `Back lost the version: ${p.url()}`) }
          else { touched = true; if (!v.over) gather({ ...v, tabs: [], opens: [] }, now, t.at) }
        }
      } catch (e) { touched = true; say(t.at, `${t.k} doesn’t click: ${e.message.split('\n').filter(l => /intercepts|Timeout|not visible|resolved/.test(l)).join(' ').slice(0, 260)}`) }
      busy--
    }
    await ctx.close()
  }))
}
await Promise.all(WHO.split(',').flatMap(w => ON.split(',').map(o => walk(w, o))))
await browser.close()
const uniq = [...new Set(bad)]
if (process.env.LIST) for (const x of pages.sort((a, b) => `${a.who}${a.on}${a.at}`.localeCompare(`${b.who}${b.on}${b.at}`))) console.log(`${x.who} ${x.on} ${x.at} · ${x.title} · blue ${x.blue.length}${x.blue.length ? ` (${x.blue.join(' · ')})` : ''}${x.over ? ' · pop-up' : ''}`)
console.log(uniq.join('\n'))
console.log(`${pages.length} pages, ${clicks} links and tabs clicked, ${backs} times Back, ${Math.round((Date.now() - t0) / 1000)} s. ${left ? `${left} NOT looked at: out of time. ` : ''}${uniq.length ? `${uniq.length} problems` : 'All good'}`)
process.exit(uniq.length || left ? 1 : 0)
