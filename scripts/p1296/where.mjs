// node scripts/p1296/where.mjs <base> — opens every link in What's where and looks for the thing, with the ring around it. A New link that finds
// nothing is written to src/template/shape/placesLost.js and its line is red. WHO=agent,leader,recruit · AT=desk,phone · LOOKS=new,old · ONLY=id,id · SAVE=1 writes
import { chromium } from 'playwright'
import { writeFileSync } from 'node:fs'
import { PLACES, hrefOf, waysOf } from '../../src/template/shape/places.js'
const base = process.argv[2], env = process.env, list = (v, all) => (v ? v.split(',') : all), W = { agent: 'A', leader: 'L', recruit: 'R' }, D = { desk: 'D', phone: 'P' }, t0 = Date.now()
const todo = list(env.LOOKS, ['new', 'old']).flatMap(look => list(env.WHO, Object.keys(W)).flatMap(who => list(env.AT, ['desk', 'phone']).flatMap(at => PLACES.filter(l => l.who.includes(W[who]) && l.on.includes(D[at]) && waysOf(l)[look] && (!env.ONLY || env.ONLY.split(',').includes(l.id))).map(l => ({ l, look, who, at })))))
const n = todo.length, bad = [], b = await chromium.launch()
await Promise.all(Array.from({ length: Number(env.N || 8) }, async () => {
  const pages = {}
  for (let t; (t = todo.shift());) {
    const { l, look, who, at } = t, phone = at === 'phone'
    if (!pages[at]) { const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' }); pages[at] = await c.newPage() }
    const p = pages[at]; let r = 'the page didn’t open'
    try {
      await p.goto(base + hrefOf(l, look, who, phone), { waitUntil: 'commit' })
      const way = waysOf(l)[look], has = (Array.isArray(way) ? way[phone ? 1 : 0] : way).includes(' | ')
      if (!has) { await p.waitForFunction(() => document.querySelector('#root')?.innerText.length > 60, null, { timeout: 15000 }); continue }
      await p.waitForFunction(() => document.documentElement?.dataset.found, null, { timeout: 32000 }); r = await p.evaluate(() => document.documentElement.dataset.found)
      if (r === 'yes') { await p.waitForTimeout(120); const box = await p.evaluate(() => { const x = document.querySelector('[data-around]')?.getBoundingClientRect(); return x && { x: x.left, y: x.top, r: x.right, b: x.bottom } }); if (!box) r = 'no ring'; else if (box.b < 0 || box.y > (phone ? 844 : 900) || box.r < 0 || box.x > (phone ? 390 : 1440)) r = 'the ring is off the screen' }
    } catch (e) { r = e.message.split('\n')[0].slice(0, 90) }
    if (r !== 'yes') bad.push({ id: l.id, look, who, at, what: l.what, r })
  }
}))
await b.close()
bad.sort((x, y) => (x.look + x.id).localeCompare(y.look + y.id)); for (const x of bad) console.log(`${x.look} ${x.id} ${W[x.who]}${D[x.at]} ${x.what.slice(0, 44)} :: ${x.r}`)
console.log(`${n} links opened, ${bad.filter(x => x.look === 'new').length} New and ${bad.filter(x => x.look === 'old').length} Today not found, ${Math.round((Date.now() - t0) / 1000)} s`)
if (env.SAVE) writeFileSync('src/template/shape/placesLost.js', `// What scripts/p1296/where.mjs couldn't find the last time it ran: '<line> <who><on>'. It has to be empty to ship.\nexport const LOST = ${JSON.stringify(bad.filter(x => x.look === 'new').map(x => `${x.id} ${W[x.who]}${D[x.at]}`))}\n`)
process.exitCode = bad.some(x => x.look === 'new') ? 1 : 0
