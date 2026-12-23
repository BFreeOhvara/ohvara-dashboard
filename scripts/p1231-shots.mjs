// P1231 — Activity on the sample portal: measures and pictures. node scripts/p1231-shots.mjs <outDir> <base> [view]
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000).unref()
const [OUT, B, only] = process.argv.slice(2); mkdirSync(OUT, { recursive: true })
const VIEWS = { agent: '/template/activity', leader: '/template/activity?agency=house', admin: '/preview/admin/activity' }
const b = await chromium.launch(); let bad = 0
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'ok  ' : 'BAD '} ${n} ${i}`) }
await Promise.all(Object.entries(VIEWS).filter(([k]) => !only || k === only).map(async ([v, url]) => {
  for (const [s, w, h] of [['desktop', 1440, 900], ['phone', 390, 844]]) for (const t of ['dark', 'light']) {
    const ph = s === 'phone', n = `${v}-${s}-${t}`
    const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: ph, hasTouch: ph })
    await c.addInitScript(x => localStorage.setItem('ohvara-theme', x), t)
    const p = await c.newPage(); p.setDefaultTimeout(30000); const errs = []; p.on('pageerror', e => errs.push(e.message))
    await p.goto(B + url); await p.waitForSelector('[data-activity] .a31-li'); await p.waitForTimeout(1500)
    await p.screenshot({ path: `${OUT}/${n}.png` })
    const m = await p.evaluate(() => ({
      side: document.documentElement.scrollWidth - innerWidth, rows: document.querySelectorAll('.a31-li').length,
      groups: [...document.querySelectorAll('[data-filter]')].map(e => `${e.dataset.filter} ${e.querySelector('.tp-num').innerText}`).join(', '),
      tall: [...document.querySelectorAll('.a31-row')].filter(e => e.offsetHeight > (innerWidth < 768 ? 130 : 48)).length,
      cut: [...document.querySelectorAll('.a31-t > span, .a31-t > b')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2).map(e => e.innerText.slice(0, 60)),
      small: [...document.querySelectorAll('[data-activity] button, [data-activity] a')].filter(e => innerWidth < 768 && e.offsetHeight && e.offsetHeight < 34).map(e => e.innerText),
    }))
    ok(`${n} no sideways scroll`, m.side <= 0); ok(`${n} rows`, m.rows > 5, `${m.rows} | ${m.groups}`); ok(`${n} one-line rows`, !m.tall, m.tall); ok(`${n} nothing cut`, !m.cut.length, m.cut.join(' / ')); ok(`${n} tap size`, !m.small.length, m.small.join())
    if (t === 'dark') {
      const roll = p.locator('[data-roll]').first(); await roll.click(); await p.waitForTimeout(300)
      ok(`${n} folded row opens`, await p.locator('.a31-more .a31-li').count() >= 3); if (v === 'leader') await p.screenshot({ path: `${OUT}/${n}-open.png` })
      if (await p.locator('.a31-undo').count()) { await p.locator('.a31-undo').first().click(); await p.waitForTimeout(300); ok(`${n} undo`, await p.locator('.a31-undone').count() === 1) }
      const before = await p.locator('.a31-li:not(.is-sub)').count()
      for (let i = 0; i < 6; i++) { await p.evaluate(() => { const e = document.querySelector('.a31-body') || document.querySelector('.a31-phone').closest('[data-ma-scroll]'); e.scrollTop = e.scrollHeight }); await p.waitForTimeout(250) }
      const after = await p.locator('.a31-li:not(.is-sub)').count(); ok(`${n} loads as you scroll`, after > before, `${before} to ${after}`)
      if (!ph) { ok(`${n} header follows`, !/Mon, Nov 2/.test(await p.innerText('.fx-act-day h2')), await p.innerText('.fx-act-day h2')); await p.click('.fx-act-today'); await p.waitForTimeout(300); ok(`${n} Today goes back`, /Mon, Nov 2/.test(await p.innerText('.fx-act-day h2'))); await p.click('[data-filter=calls]'); await p.waitForTimeout(300); ok(`${n} filter`, await p.$$eval('.a31-li', e => e.length && e.every(x => x.dataset.group === 'calls'))) }
    }
    ok(`${n} no errors`, !errs.length, errs.join('|').slice(0, 200)); await c.close()
  }
}))
await b.close(); console.log(bad ? `${bad} BAD` : 'all good')
