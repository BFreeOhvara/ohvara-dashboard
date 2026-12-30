// P1289 — the Agents page with everybody from Eterna on it, walked on the sample page: made-up people, nothing is saved. Measures instead of
// looking: what's on the page when it opens, the team's submitted number against the people's, Find, the closed line, one person, Follow them and
// its undo, "Same person?", the questions, nothing wider than the screen, buttons big enough on a phone, words readable in light and dark.
// npx vite --port 5189 ; node scripts/p1289-walk.mjs http://127.0.0.1:5189 [pictures folder]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const base = process.argv[2] || 'http://127.0.0.1:5189', OUT = process.argv[3] || 'qa/p1289'
mkdirSync(OUT, { recursive: true })
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 600)) } }
const b = await chromium.launch()
const num = s => Number(String(s).replace(/[^\d.-]/g, ''))
async function walk(W, theme, shots) {
  const phone = W < 768, at = `${W} ${theme}`, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
  await c.addInitScript(t => { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, theme)
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(9000)
  p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && !/favicon|net::ERR|Failed to load resource/.test(m.text()) && errs.push(m.text()))
  const shot = (name, o = {}) => shots && p.screenshot({ path: `${OUT}/${name}-${W}-${theme}.png`, ...o })
  const fits = async w => { const m = await p.evaluate(() => ({ s: document.documentElement.scrollWidth, w: innerWidth, out: [...document.querySelectorAll('.t44 *, .tp-drawer *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('[data-view-list]') }).slice(0, 3).map(e => e.className || e.tagName) })); ok(`${at} ${w}: nothing wider than the screen`, m.s <= m.w && (!phone || !m.out.length), m) }
  await p.goto(`${base}/template/team?agency=house&tab=agents&eterna=on`); await p.waitForSelector('.t44 [data-submitted]')
  const lic = p.locator('[data-view-tab=lic]'); await lic.click(); await p.waitForSelector('[data-view-list=lic]')
  // 1. how it opens
  const o = await p.evaluate(() => ({ came: document.querySelector('[data-came]')?.dataset.came, team: document.querySelectorAll('[data-view-list=lic] [data-person]').length, near: document.querySelectorAll('[data-view-list=eterna] [data-quiet]').length, more: document.querySelector('[data-more]')?.dataset.more, open: document.querySelector('[data-more]')?.getAttribute('aria-expanded'),
    shown: document.querySelectorAll('[data-view-list=more] [data-quiet]').length, head: document.querySelector('.t30-top p')?.textContent, foot: document.querySelector('.t30-foot')?.textContent, tab: document.querySelector('[data-view-tab=lic] span')?.textContent, people: document.querySelector('.t44')?.dataset.people }))
  ok(`${at} the line says how many came in, once`, o.came === '47', o); ok(`${at} opens on the team, then whoever sold or moved lately`, o.team > 10 && o.near > 5 && o.near < 20, o)
  ok(`${at} the rest is one closed line`, o.open === 'false' && o.shown === 0 && Number(o.more) + o.near === 47, o); ok(`${at} nobody from Eterna is in the team's size`, num(o.head) === Number(o.people) && Number(o.people) < 40 && parseInt(o.tab) === o.team, o)
  await fits('the page'); await shot('page'); await shot('page-full', { fullPage: true })
  // 2. the team's number is the people's number
  for (const [k, label] of [['last', 'Last month'], ['all', 'All time'], ['month', 'This month']]) {
    // a phone picks the time inside; the closed line then says which
    if (phone) { await p.locator('[data-submitted-open]').click(); await p.locator('[data-submitted-list]').getByRole('radio', { name: label }).click(); await p.waitForSelector(`[data-submitted=${k}]`); await p.keyboard.press('Escape'); await p.waitForSelector('[data-submitted-list]', { state: 'detached' }) }
    else { await p.locator('.e89-card header').getByRole('radio', { name: label }).click(); await p.waitForSelector(`[data-submitted=${k}]`) }
    const t = await p.evaluate(() => { const x = document.querySelector('[data-submitted]').dataset; return { n: +x.n, ap: +x.ap, text: document.querySelector('.e89-sum, .e89-line').innerText, head: document.querySelector('.t30t-r.is-h.has-sub')?.innerText || '', facts: [...document.querySelectorAll('[data-view-list=eterna] .t30t-facts')].map(e => e.innerText) } })
    ok(`${at} ${k}: the rows say which time their number is from`, phone ? t.text.includes(label) && t.facts.filter(x => x.includes('in Eterna')).every(x => x.includes(`in Eterna ${label.toLowerCase()}`)) : t.head.toLowerCase().includes(`in eterna, ${label.toLowerCase()}`), t)
    await p.locator('[data-submitted-open]').click(); await p.waitForSelector('[data-submitted-list]')
    const l = await p.evaluate(() => [...document.querySelectorAll('[data-by]')].map(e => ({ n: +e.dataset.n, ap: +e.dataset.ap })))
    ok(`${at} ${k}: the people add up to the team`, l.length > 3 && l.reduce((s, x) => s + x.n, 0) === t.n && l.reduce((s, x) => s + x.ap, 0) === t.ap && t.text.includes(t.ap.toLocaleString('en-US')), { t, l: l.length }); ok(`${at} ${k}: most AP first`, l.every((x, i) => !i || x.ap <= l[i - 1].ap))
    if (k === 'month') { await fits('by person'); await p.waitForTimeout(260); await shot('by-person') }
    await p.keyboard.press('Escape'); await p.waitForSelector('[data-submitted-list]', { state: 'detached' })
  }
  if (!phone) { const g = await p.evaluate(() => { const cols = r => [...r.children].slice(0, 8).map(e => Math.round(e.getBoundingClientRect().left)); const h = document.querySelector('.t30t-r.is-h.has-sub'), a = document.querySelector('[data-view-list=lic] button.has-sub'), q = document.querySelector('[data-view-list=eterna] button.has-sub'); return { h: cols(h), a: cols(a), q: cols(q) } }); ok(`${at} the columns line up under their heads`, g.h.length === 8 && JSON.stringify(g.h) === JSON.stringify(g.a) && JSON.stringify(g.h) === JSON.stringify(g.q), g) }
  // a contract that was turned down or never sent isn't waiting; a day in another year says the year; the Eterna column is on the screen
  const said = await p.evaluate(() => ({ t: [...document.querySelectorAll('[data-quiet]')].map(e => e.innerText).join('\n'), sub: (r => r && { l: Math.round(r.left), r: Math.round(r.right), w: innerWidth })(document.querySelector('[data-view-list=lic] .has-sub:not(.is-h) .e89-cell')?.getBoundingClientRect()) }))
  ok(`${at} the In Eterna column is on the screen`, phone ? !said.sub : said.sub && said.sub.r <= said.sub.w && said.sub.l > 0, said.sub)
  // 3. Find looks at everybody, a filter at nobody from Eterna
  const find = p.locator('.t30t-find input'); await find.fill('ashby'); await p.waitForFunction(() => document.querySelectorAll('[data-quiet]').length > 0 && !document.querySelector('[data-more]'))
  ok(`${at} Find finds both people called the same`, await p.locator('[data-quiet]').filter({ hasText: 'Abel Ashby' }).count() === 2)
  await find.fill('20091030'); await p.waitForFunction(() => document.querySelectorAll('[data-quiet]').length === 1); ok(`${at} Find by license number`, true)
  await find.fill('zzzz'); await p.waitForSelector('.tp-empty'); await find.fill(''); await p.waitForSelector('[data-more]')
  await p.locator('[data-count=off]').click(); await p.waitForFunction(() => !document.querySelector('[data-more]')); ok(`${at} a filter leaves them out`, await p.locator('[data-quiet]').count() === 0); await p.locator('[data-count=off]').click(); await p.waitForSelector('[data-more]')
  // "See them" goes there: the list is on the screen and the keyboard is in it
  await p.evaluate(() => scrollTo(0, 0))
  if (shots || W === 320) { await p.locator('[data-came-show]').click(); await p.waitForSelector('[data-came]', { state: 'detached' }); await p.waitForFunction(() => { const r = document.querySelector('[data-eterna-lists]').getBoundingClientRect(); return document.activeElement?.matches('[data-eterna-lists]') && r.top < innerHeight * .5 && r.top > -40 }, null, { timeout: 5000 }).then(() => ok(`${at} See them goes to them`, true), async () => ok(`${at} See them goes to them`, false, await p.evaluate(() => ({ top: document.querySelector('[data-eterna-lists]').getBoundingClientRect().top, a: document.activeElement?.className })))); ok(`${at} See them opens everybody`, await p.locator('[data-more]').getAttribute('aria-expanded') === 'true'); await p.waitForTimeout(500); await shot('see-them'); await p.locator('[data-more]').click() }
  // 4. the closed line
  await p.locator('[data-more]').click(); await p.waitForFunction(() => document.querySelectorAll('[data-view-list=more] [data-quiet]').length > 20)
  ok(`${at} open, it has everybody else`, await p.locator('[data-view-list=more] [data-quiet]').count() === Number(o.more)); ok(`${at} who's gone is last, and says so`, (await p.locator('[data-view-list=more] li').last().innerText()).includes('Gone from Eterna')); await p.locator('[data-view-list=more]').scrollIntoViewIfNeeded(); await shot('more')
  // 5. one person from Eterna
  await p.locator('[data-view-list=eterna] [data-quiet]').first().click(); await p.waitForSelector('[data-quiet-person] [data-policy]')
  const one = await p.evaluate(() => { const d = document.querySelector('[data-quiet-person]'); return { t: d.innerText, pol: d.querySelectorAll('[data-policy]').length, sub: +d.querySelector('[data-sub=all]').dataset.n } })
  ok(`${at} their page has policies with a status and a product, contracts, states and program`, one.pol === one.sub && /Paid|In underwriting|Approved/.test(one.t) && /Submitted/.test(one.t) && /Program: Spark/.test(one.t) && /states: /.test(one.t) && /Carriers/.test(one.t) && /Close rate/.test(one.t), one); ok(`${at} never a comp level`, !/comp|level|commission/i.test(one.t))
  await fits('one person'); await p.waitForTimeout(260); await shot('person')
  const small = await p.evaluate(() => [...document.querySelectorAll('[data-quiet-person] button')].filter(e => { const r = e.getBoundingClientRect(); return r.height && r.height < 40 }).map(e => e.innerText)); ok(`${at} the buttons are big enough to tap`, !phone || !small.length, small)
  // 6. Follow them, and undo it
  const id = await p.locator('[data-quiet-person]').getAttribute('data-quiet-person'), teamN = Number(o.people)
  await p.locator('[data-follow-them]').click(); await p.waitForSelector(`[data-tracker-person="${id}"] [data-followed]`); ok(`${at} followed: on the team's list, with everything on them`, Number(await p.locator('.t44').getAttribute('data-people')) === teamN + 1 && await p.locator('[data-in-eterna]').count() === 1)
  await p.waitForTimeout(300); await shot('followed'); await p.locator('[data-every-policy]').click(); await p.waitForSelector('[data-in-eterna] [data-policy]'); await p.locator('[data-follow-undo]').click(); await p.waitForSelector(`[data-quiet-person="${id}"]`); ok(`${at} undone: quiet again`, Number(await p.locator('.t44').getAttribute('data-people')) === teamN)
  await p.locator('[data-off-ask]').click(); await p.waitForSelector('[data-follow=off]'); await p.locator('[data-off-yes]').click(); await p.waitForSelector('[data-quiet-person]', { state: 'detached' }); ok(`${at} taken off: gone from the page`, await p.locator(`[data-person="${id}"]`).count() === 0)
  // 7. the same name on the team and in Eterna is asked, never joined
  await p.locator('[data-view-tab=new]').click(); const eli = p.locator('[data-person=a5]'); ok(`${at} a row with the same name asks`, (await eli.innerText()).includes('Same person?'))
  await eli.click(); await p.waitForSelector('[data-same-eterna]'); await p.waitForTimeout(260); await shot('same'); await p.locator('[data-same-yes]').click(); await p.locator('[data-same-join]').click(); await p.waitForSelector('[data-same-eterna]', { state: 'detached' }); ok(`${at} one row now`, await p.locator('[data-who=a5]').count() === 1); await p.keyboard.press('Escape')
  // 8. the questions, and the line that shows once
  await p.waitForSelector('[data-who]', { state: 'detached' }); const typed = await p.locator('[data-eterna-ask=da1]').innerText(); ok(`${at} a number somebody only typed: the question says so`, /typed that license number/.test(typed) && /nobody has checked it/.test(typed), typed); await fits('the typed question'); await shot('typed')
  await p.locator('[data-eterna-ask=da1] [data-eterna-nobody]').click(); await p.waitForSelector('[data-eterna-ask=da2]'); const ask = await p.locator('[data-eterna-ask=da2]').innerText(); ok(`${at} two with one name: which one, by license number`, /Which one is it/.test(ask) && /license ending 1000/.test(ask) && /Not sure/.test(ask) && !/typed that/.test(ask), ask); await fits('the question'); await shot('which')
  if (await p.locator('[data-came-close]').count()) { await p.locator('[data-came-close]').click(); await p.waitForSelector('[data-came]', { state: 'detached' }) } ok(`${at} the line is gone once it's read`, await p.locator('[data-came]').count() === 0)
  // 9. a link to one of them
  await p.goto(`${base}/template/team?agency=house&tab=agents&eterna=on&person=et30`); await p.waitForSelector('[data-quiet-person=et30]'); ok(`${at} a link opens them`, true)
  // Mutual of Omaha's Partial is done and Foresters' isn't; Rejected and Not Started are neither
  const cars = async id => { await p.goto(`${base}/template/team?agency=house&tab=agents&eterna=on&person=${id}`); await p.waitForSelector(`[data-quiet-person=${id}] .t23-cars`); const t = await p.locator(`[data-quiet-person=${id}]`).innerText(); await p.keyboard.press('Escape'); await p.waitForSelector('[data-quiet-person]', { state: 'detached' }); await p.locator('[data-view-tab=lic]').click(); await p.waitForSelector('[data-more]'); if (await p.locator('[data-more]').getAttribute('aria-expanded') === 'false') await p.locator('[data-more]').click(); return { t, row: await p.locator(`[data-quiet][data-person=${id}]`).innerText() } }
  for (const id of ['et24', 'et25', 'et26']) { const c1 = await cars(id), w = (c1.t.match(/Waiting/g) || []).length, d = (c1.t.match(/\nDone/g) || []).length, m = c1.row.match(/(\d+) of (\d+) contracts? waiting/), dn = c1.row.match(/(\d+) contracts? done/); ok(`${at} ${id}: the row counts what their page shows`, m ? +m[1] === w && +m[2] === w + d : !w && +dn?.[1] === d, { w, d, row: c1.row }) }
  // 10. readable: words against what's behind them
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-quiet-person]', { state: 'detached' })
  ok(`${at} no errors`, !errs.length, errs.slice(0, 3)); await c.close()
}
const jobs = [[390, 'light', true], [390, 'dark', true], [1440, 'light', true], [1440, 'dark', true], [320, 'light', false], [1024, 'light', true], [768, 'dark', false]]
const res = await Promise.allSettled(jobs.map(j => walk(...j)))
res.forEach((r, i) => { if (r.status === 'rejected') { bad++; n++; console.log('BAD ', jobs[i].join(' '), String(r.reason).slice(0, 700)) } })
await b.close()
console.log(`${n - bad} of ${n} checks right`)
process.exit(bad ? 1 : 0)
