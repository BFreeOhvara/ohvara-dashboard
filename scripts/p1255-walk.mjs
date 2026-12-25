// P1255 — Help and search on the sample portal, as each kind of person, both sizes, light and dark.
//   npx vite --port 5255   then   node scripts/p1255-walk.mjs [shots dir]
import { join } from 'node:path'
import { start, sides } from './p1255-lib.mjs'
const OUT = process.argv[2]
const { b, open } = await start()
let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log('BAD ', what, more) } }
const WHO = {
  agent: ['/template', '', ['team', 'build'], ['post', 'agents', 'athena', 'saving']],
  full: ['/template', 'products=leads,servicing', ['live', 'clients', 'emails', 'submit'], ['sales']],
  new: ['/template', 'products=none', ['sales', 'team'], ['live', 'clients', 'emails']],
  member: ['/template', 'teammember=house&saving=on', ['member', 'news', 'saving'], ['team', 'agents', 'post']],
  leader: ['/template', 'agency=house&a1235=i-list&saving=on', ['agents', 'steps', 'post', 'questions', 'recruitcalls', 'athena', 'ideas', 'savingteam'], ['news', 'team', 'member']],
  tracker: ['/template', 'agency=house', ['athenateam'], ['athena', 'ideas']],
  owner: ['/template', 'agency=active', ['agents', 'add', 'post'], ['steps', 'recruitcalls', 'questions', 'portal']],
}
const jobs = []
for (const [who, [path, q, yes, no]] of Object.entries(WHO)) for (const w of [1440, 390, 360]) for (const theme of ['light', 'dark']) {
  if ((w === 360 && theme === 'dark')) continue
  jobs.push(async () => {
    const at = `${who} ${w} ${theme}`, phone = w < 800
    const p = await open(phone ? `${path}?s=help${q ? `&${q}` : ''}` : `${path}${q ? `?${q}` : ''}`, { w, theme })
    // Athena's sample scene opens her window; close it first
    if (/a1235/.test(q)) { const x = p.locator('.a35 [aria-label="Close"], [data-a35] [aria-label="Close"], button[aria-label="Close"]').first(); if (await x.count()) await x.click().catch(() => {}); await p.waitForTimeout(400) }
    if (!phone) await p.click('.fx-rail [aria-label="Help and support"]')
    await p.waitForSelector('[data-help]'); await p.waitForTimeout(700)
    const ids = await p.$$eval('[data-help]', l => l.map(e => e.dataset.help))
    ok(`${at}: has ${yes}`, yes.every(x => ids.includes(x)), `got ${ids}`); ok(`${at}: hasn't ${no}`, !no.some(x => ids.includes(x)), `got ${ids}`)
    if (OUT) await p.screenshot({ path: join(OUT, `${who}-${w}-${theme}.png`) })
    // open every answer: each reads, none sticks out, every row is big enough to tap
    const r = await p.evaluate(async () => {
      const out = []; const tick = () => new Promise(f => setTimeout(f, 15))
      for (const e of document.querySelectorAll('[data-help]')) {
        const btn = e.querySelector('button'); if (btn.getAttribute('aria-expanded') !== 'true') { btn.click(); await tick() }
        const a = e.querySelector('p'), box = e.getBoundingClientRect()
        if (!a || a.scrollWidth > a.clientWidth + 1 || box.right > innerWidth || box.left < 0 || /undefined|null/.test(a.innerText)) out.push(e.dataset.help)
        if (btn.getBoundingClientRect().height < (innerWidth < 800 ? 44 : 36)) out.push(`${e.dataset.help} short`)
      }
      return out
    })
    ok(`${at}: every answer opens and fits`, !r.length, r.join())
    await p.fill('[aria-label="Search help"]', 'cancel'); await p.waitForTimeout(150)
    ok(`${at}: the box finds cancel first`, await p.locator('[data-help]').first().getAttribute('data-help') === 'cancel')
    await p.fill('[aria-label="Search help"]', 'zzqx'); await p.waitForTimeout(150); ok(`${at}: says so when there's nothing`, /Nothing in Help for that yet/.test(await p.innerText('body')))
    ok(`${at}: page not wider`, (await sides(p)).page <= 0); ok(`${at}: no page errors`, !p.errs.length, p.errs.join(' | ').slice(0, 200))
    await p.context().close()
  })
}
// from search to the answer
for (const w of [1440, 390]) jobs.push(async () => {
  const p = await open(w < 800 ? '/template?s=search&agency=house' : '/template?agency=house', { w }), at = `search ${w}`
  if (w > 800) await p.click('.fx-rail [aria-label^="Search"]')
  await p.waitForTimeout(500); await p.locator(w > 800 ? '.fx-pal-in input' : 'input[aria-label^="Search pages"]').fill('contest'); await p.waitForTimeout(500)
  if (OUT) await p.screenshot({ path: join(OUT, `search-${w}.png`) })
  await p.click('[data-entry="h-post"]'); await p.waitForSelector('[data-help="post"] p', { timeout: 6000 }); await p.waitForTimeout(700)
  const box = await p.locator('[data-help="post"]').boundingBox(); ok(`${at}: opens on the answer`, box.y > 0 && box.y + box.height < (w < 800 ? 844 : 900), JSON.stringify(box))
  if (OUT) await p.screenshot({ path: join(OUT, `answer-${w}.png`) })
  await p.context().close()
})
// phone search: Book a call, and the Settings screens
for (const [type, entry, see] of [['book a call', 'a-book', 'Book a call'], ['carrier emails', 'p-set-email', 'Connect carrier emails'], ['booking hours', 'p-set-calls', 'Booking hours'], ['password', 'a-password', 'Current password']]) jobs.push(async () => {
  const p = await open('/template?s=search&products=leads,servicing'); await p.locator('input[aria-label^="Search pages"]').fill(type); await p.waitForTimeout(400); await p.click(`[data-entry="${entry}"]`); await p.waitForTimeout(1200)
  ok(`phone search ${type}`, (await p.innerText('body')).toLowerCase().includes(see.toLowerCase()), p.url())
  if (OUT) await p.screenshot({ path: join(OUT, `go-${entry}.png`) })
  if (entry === 'a-book') { ok('the window is open', await p.locator('[role="dialog"]').count() > 0); await p.keyboard.press('Escape'); await p.waitForTimeout(600); ok('book closes and stays closed', !/book=1/.test(p.url()), p.url()) }
  await p.context().close()
})
// the avatar menu's Help opens Help
jobs.push(async () => { const p = await open('/template', { w: 1440 }); await p.locator('[aria-label^="Your account"]').click(); await p.waitForTimeout(400); await p.click('[data-row="Help"]'); await p.waitForSelector('[data-help]'); ok('menu Help opens Help', true); await p.context().close() })
const [part, of] = (process.env.PART || '0/1').split('/').map(Number); for (let i = jobs.length - 1; i >= 0; i--) if (i % of !== part) jobs.splice(i, 1)
await Promise.all(Array.from({ length: 3 }, async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok('step ran', false, e.message.split('\n').slice(0, 3).join(' ')) } } }))
console.log(`${n - bad} of ${n}`); await b.close()
