// P1303 — the two spots owl.mjs can't tell apart: Activity's filter, and her face next to an answer in the older chat (Team Leaders). node scripts/p1303/rest.mjs
import { chromium } from 'playwright'
const b = await chromium.launch(), at = `http://localhost:${process.env.NEW || 5323}/template`
const say = async (name, el) => console.log(name, JSON.stringify(await el.evaluate(e => { const a = e.querySelector('svg').getBoundingClientRect(), o = e.getBoundingClientRect(); return { px: a.width, box: o.width, dx: +(a.left + a.width / 2 - o.left - o.width / 2).toFixed(2), dy: +(a.top + a.height / 2 - o.top - o.height / 2).toFixed(2) } })))
await Promise.all([0, 1].flatMap(ph => [['filter now', '/activity?a1235=closed&agency=house'], ['filter new', '/activity?look=new&a1235=closed&agency=house'], ['filter now, agent', '/activity?a1235=closed&teammember=house'], ['older chat', '?agency=house']].map(async ([n, u]) => {
  const c = await b.newContext({ viewport: ph ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!ph, reducedMotion: 'reduce' }), p = await c.newPage(), name = `${n} ${ph ? 390 : 1440}`; p.setDefaultTimeout(12000)
  try {
    await p.goto(at + u)
    if (n === 'older chat') { await p.locator('[data-athena-open]:visible').first().click(); const t = p.locator('.at-empty').locator('xpath=ancestor::*[.//textarea][1]').locator('textarea').first(); await t.fill('Marcus passed today'); await t.press('Enter'); const f = p.locator('.at-m .at-mark:visible').first(); await f.waitFor(); await say(name, f) }
    else { const f = p.locator('[data-filter="athena"] .a31-ic:visible'); if (!ph) { await f.first().waitFor(); await say(name, f.first()) } else console.log(name, 'pictures in the filter:', await f.count()) }
  } catch (e) { console.log(name, 'FAILED', e.message.split('\n')[0]) } await c.close()
})))
await b.close()
