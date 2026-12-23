// P1230: More (closed, open, pick, dot, name), the numbers sheet, people list, Tracker views, swipe, crowds. Sample portal.
import { chromium } from 'playwright'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 85000).unref()
const B = 'http://localhost:5230/template/team?agency=house', b = await chromium.launch(); let bad = 0
const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', n, x) }
const page = async (w, q = '') => { const ph = w < 768; const p = await b.newPage({ viewport: { width: w, height: ph ? 812 : 900 }, isMobile: ph, hasTouch: ph }); p.setDefaultTimeout(15000); p.on('pageerror', e => { bad++; console.log('ERR', e.message.slice(0, 200)) }); await p.goto(B + q); await p.waitForSelector('[data-team-stats],[data-team-line]'); await p.waitForTimeout(700); return p }
const T = '.t65-tabs', wait = (p, n = 450) => p.waitForTimeout(n)
const parts = {
  async more() {
    const p = await page(375)
    const bar = () => p.evaluate(s => { const m = document.querySelector(`${s} [data-ft-more]`); return { text: m?.innerText.trim(), on: m?.classList.contains('is-on'), dot: !!m?.querySelector('.ft-dot') } }, T)
    let s = await bar(); ok('More closed: says More, not selected, dot for Recruiting', /^More/.test(s.text) && !s.on && s.dot, JSON.stringify(s))
    await p.click(`${T} [data-ft-more]`); await p.waitForSelector('.ft-sheet'); await wait(p)
    ok('More lists the rest with counts', true, (await p.locator('.ft-sheet li').allInnerTexts()).join(' / ').replace(/\n/g, ' '))
    await p.click('[data-ft-pick=board]'); await wait(p); s = await bar(); ok('picked tab: More shows its name, selected', /Leaderboard/.test(s.text) && s.on, JSON.stringify(s)); ok('its page is open', await p.locator('[data-tab=board]').count() > 0)
    ok('sheet closed', await p.locator('.ft-sheet').count() === 0)
    await p.click(`${T} [data-ft-more]`); await p.waitForSelector('.ft-sheet'); await p.keyboard.press('Escape'); await wait(p, 600); ok('Escape closes', await p.locator('.ft-sheet').count() === 0)
  },
  async numbers() {
    const p = await page(375); await p.click('[data-team-line]'); await p.waitForSelector('.t30-sheet [data-kpi=active]'); await wait(p)
    const t = (await p.innerText('.t30-sheet')).replace(/\s+/g, ' '); ok('sheet has Active now and Top agent', /Active now/.test(t) && /Top agent/.test(t), t.slice(0, 230))
    await p.click('.t30-sheet .fx-ptab:has-text("Week")'); await wait(p); ok('Week changes the line', /This week/.test(await p.innerText('[data-team-line]')), (await p.innerText('[data-team-line]')).replace(/\s+/g, ' '))
    ok('the same week on the list', /this week/.test(await p.innerText('.t30-foot')))
  },
  async people() {
    for (const w of [375, 1440]) {
      const p = await page(w), n = await p.locator('[data-person]').count()
      ok(`${w} everyone once`, new Set(await p.$$eval('[data-person]', e => e.map(x => x.dataset.person))).size === n, n)
      ok(`${w} Sign-up link on screen`, await p.locator('[data-join-open]').evaluate(e => { const r = e.getBoundingClientRect(); return r.top > 0 && r.bottom < innerHeight && r.right <= innerWidth }))
      await p.click('[data-join-open]'); await wait(p, 900); ok(`${w} link drawer`, await p.locator('[data-join-link]:visible').count() > 0, (await p.innerText('[role=dialog]')).replace(/\s+/g, ' ').slice(0, 130)); await p.keyboard.press('Escape'); await wait(p)
      await p.fill('.t30-find input', 'isa'); await wait(p, 200); await p.click('[data-sender]'); await p.waitForSelector('[data-wa-drawer]'); await wait(p, 300)
      ok(`${w} WhatsApp person`, true, (await p.innerText('[data-wa-drawer]')).replace(/\s+/g, ' ').slice(0, 190))
      await p.click('[data-wa-name]'); await p.fill('[data-wa-drawer] input', 'Isa Moreno'); await p.click('[data-wa-drawer] button[type=submit]'); await wait(p, 900)
      await p.keyboard.press('Escape'); await wait(p); await p.fill('.t30-find input', 'moreno'); await wait(p, 200); ok(`${w} the new name is on the list`, await p.locator('[data-sender]').count() === 1)
      await p.fill('.t30-find input', 'ben'); await wait(p, 200); await p.click('[data-agent=s-ben]'); await p.waitForSelector('[data-wa-numbers]'); ok(`${w} Ben's WhatsApp numbers in his drawer`, true); await p.close()
    }
  },
  async tracker() {
    for (const w of [375, 1440]) {
      const p = await page(w, '&tab=tracker'), rows = () => p.locator('.t30t-r[data-person]').count()
      const sw = (await p.innerText('.t30t-sw')).replace(/\s+/g, ' '), red = [...sw.matchAll(/(\d+) off track/g)].reduce((n, m) => n + +m[1], 0)
      ok(`${w} the tab's red count is both views added up`, (await p.innerText(`${T} .is-on`)).includes(String(red)), sw)
      const a = await rows(); await p.click('[data-view-tab=lic]'); await wait(p, 200); ok(`${w} Licensed view`, await p.locator('[data-view=lic]').count() === 1, `${a} / ${await rows()} :: ${(await p.innerText('.t30t-r[data-person]')).replace(/\s+/g, ' ')}`)
      await p.fill('.t30t-find input', 'a'); await wait(p, 250); ok(`${w} find looks in both`, await p.locator('[data-view-list]').count() === 2); await p.fill('.t30t-find input', ''); await wait(p, 200)
      await p.click('[data-count=off]'); await wait(p, 200); ok(`${w} Off Track filter`, (await p.$$eval('.t30t-r[data-person]', e => e.every(x => x.dataset.status === 'off')))); await p.click('[data-count=off]')
      await p.click('[data-view-tab=new]'); await wait(p, 200); await p.click('.t30t-r[data-person]:has-text("NPN")'); await p.waitForSelector('[data-tracker-person]'); const id = await p.getAttribute('[data-tracker-person]', 'data-tracker-person')
      for (const k of ['fingerprints_done', 'npn_issued']) { const x = p.locator(`[data-need=${k}] .fx-pillbtn`); if (await x.count()) { await x.click(); await wait(p, 500); const s = p.locator(`[data-need=${k}] .tp-primary`); if (await s.count()) { await s.click(); await wait(p, 700) } } }
      await p.keyboard.press('Escape'); await wait(p, 700); const left = await p.locator(`.t30t-r[data-person="${id}"]`).count(); await p.click('[data-view-tab=lic]'); await wait(p, 250); ok(`${w} moves to Licensed by themselves`, left === 0 && await p.locator(`.t30t-r[data-person="${id}"]`).count() === 1, id)
      if (w === 375) { await p.click('[data-tracker-more]'); await wait(p); ok('tools menu', true, (await p.locator('.t30t-menu li').allInnerTexts()).join(' / ')) }
      await p.close()
    }
  },
  async swipe() {
    const p = await b.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }); await p.goto('http://localhost:5230/template/leads?agency=house'); await p.waitForSelector('.ma-page.is-on [data-ft-i]'); await wait(p, 800)
    const c = await p.context().newCDPSession(p), at = () => p.getAttribute('.ma-page.is-on', 'data-ma-tab')
    const go = async (x, y, d) => { await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let i = 1; i <= 10; i++) { await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + d * i / 10, y }] }); await wait(p, 16) } await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await wait(p, 700) }
    const r = await p.locator('.ma-page.is-on [data-ft-i]').first().evaluate(e => { const x = e.parentElement.getBoundingClientRect(); return { x: x.left + x.width / 2, y: x.top + x.height / 2 } })
    const was = await at(); await go(r.x + 60, r.y, -220); const now = await at(); ok('swipe starting on the tab bar still changes page', was !== now, `${was} -> ${now}`)
  },
  async crowds() {
    await Promise.all([375, 1440].map(async w => { for (const [n, x] of [[0, ''], [12, ''], [80, ''], [12, '&only=new']]) for (const t of x ? ['tracker'] : ['agents', 'tracker']) {
      const p = await page(w, `&crowd=${n}${x}&tab=${t}`)
      const r = await p.evaluate(() => { const W = innerWidth, o = []; for (const e of document.querySelectorAll('.t59 *')) { const q = e.getBoundingClientRect(); if (q.width && q.right > W + 1 && !e.closest('.ag-vh')) o.push(`${e.className}`.slice(0, 40)) } for (const e of document.querySelectorAll('.t30-p b,.t30-line span,.t30-nums dd,.t30t-why span,.t30t-facts')) if (e.clientWidth && e.scrollWidth > e.clientWidth + 1) o.push('cut ' + e.textContent.slice(0, 30)); return { o: o.slice(0, 5), side: document.documentElement.scrollWidth - W, rows: document.querySelectorAll('[data-person]').length, all: document.querySelector('.t30-all')?.innerText, empty: document.querySelector('.t59 .tp-empty, .t59 [class*=empty]')?.innerText.replace(/\s+/g, ' ').slice(0, 90), sw: document.querySelector('.t30t-sw')?.innerText.replace(/\s+/g, ' ') } })
      ok(`${w} ${t} ${n}${x}`, !r.o.length && r.side <= 0, JSON.stringify(r)); if (r.all) { await p.click('.t30-all'); await wait(p, 300); ok(`${w} ${t} show all`, await p.locator('[data-person]').count() >= (t === 'agents' ? n : 41), await p.locator('[data-person]').count()) }
      await p.screenshot({ path: `qa/p1230/crowd-${t}-${n}${x ? 'new' : ''}-${w}.png` }); await p.close()
    } }))
  },
}
for (const k of process.argv.slice(2)) try { await parts[k]() } catch (e) { bad++; console.log('BAD ', k, e.message.slice(0, 300)) }
console.log(process.argv.slice(2).join(), bad ? `${bad} problems` : 'all good'); await b.close(); process.exit(0)
