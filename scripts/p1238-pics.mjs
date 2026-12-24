// P1238 pictures and measures: a Team Leader's ideas through Athena, on sample data. node scripts/p1238-pics.mjs <outDir>
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true }); const B = 'http://localhost:5238'
const tap = async p => { await p.locator('[data-yes]').last().click(); await p.waitForFunction(() => /on the list/.test(document.querySelector('.a35-log').innerText)) }
const bell = async p => { await p.locator('button[aria-label^="Notifications"]:visible').first().click(); await p.waitForFunction(() => /Your idea is live/.test(document.body.innerText)) }
const T = '/template/?a1235='
const SHOTS = {   // address, phone, theme, what to wait for, then
  good: [T + 'i-good', 1, 'light', '.a35'], got: [T + 'i-good', 1, 'light', '.a35', tap], exists: [T + 'i-exists', 1, 'dark', '.a35'], vague: [T + 'i-vague', 1, 'light', '.a35'], easier: [T + 'i-easier', 1, 'dark', '.a35'],
  news: [T + 'i-news', 1, 'light', '.a35'], bell: [T + 'i-bell', 1, 'light', '[data-owl]:visible', bell], list: [T + 'i-list', 1, 'dark', '.a38-list'], desk: [T + 'i-good', 0, 'light', '.a35', tap], 'desk-list': [T + 'i-list', 0, 'dark', '.a38-list'],
}
const SHEETS = { '1-tell-her': [['good', 'One question, then two lines back'], ['got', 'After That’s it'], ['vague', 'Vague: two questions at most'], ['easier', 'An easier way, offered once']],
  '2-after': [['exists', 'Already there: she changes it on a tap'], ['bell', 'The bell'], ['news', 'A question back, a bug, and “it’s live”'], ['list', 'The team’s ideas, inside Athena']],
  '3-computer': [['desk', 'The same on a computer'], ['desk-list', 'The team’s ideas']] }
const b = await chromium.launch(); const only = process.argv[3]?.split(',')
await Promise.all(Object.entries(SHOTS).filter(([k]) => !only || only.includes(k)).map(async ([k, [u, ph, theme, wait, then]]) => { try {
  const c = await b.newContext({ viewport: ph ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!ph, hasTouch: !!ph, deviceScaleFactor: ph ? 1.5 : 1, reducedMotion: 'reduce', colorScheme: theme })
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const p = await c.newPage(); p.setDefaultTimeout(9000); const err = []; p.on('pageerror', e => err.push(e.message))
  await p.goto(B + u, { timeout: 60000 }); await p.waitForSelector(wait, { timeout: 45000 }); if (then) await then(p); await p.waitForTimeout(1200)
  const m = await p.evaluate(() => { const names = /brayden|jordan|raven/i.test(document.body.innerText)
    const roots = [...document.querySelectorAll('.a35')]; const all = roots.flatMap(r => [...r.querySelectorAll('*')])
    return { names, page: document.documentElement.scrollWidth - innerWidth, theme: document.documentElement.dataset.theme,
      over: [...new Set(all.filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis').map(e => String(e.className?.baseVal ?? e.className) || e.tagName))],
      small: [...new Set(all.filter(e => e.matches('button, a, summary')).filter(e => { const r = e.getBoundingClientRect(); return r.height > 0 && r.height < 44 }).map(e => `${(e.innerText || e.ariaLabel || '').slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`))] }
  })
  console.log(k, JSON.stringify(m), err.join(' | ')); await p.screenshot({ path: `${OUT}/${k}.png` }); await c.close()
} catch (e) { console.log(k, 'FAILED', e.message.split('\n')[0]); process.exitCode = 1 } }))
await Promise.all(Object.entries(SHEETS).map(async ([name, items]) => {
  const ph = !name.includes('computer'); const w = ph ? 300 : 760
  const p = await b.newPage({ viewport: { width: items.length * (w + 24) + 24, height: 400 } })
  await p.setContent(`<body style="margin:0;padding:20px 24px;background:#7d8590;font:600 15px system-ui;color:#fff;display:inline-flex;gap:24px">${items.map(([k, t]) => `<div style="width:${w}px"><p style="margin:0 0 10px;min-height:${ph ? 40 : 20}px">${t}</p><img style="width:100%;border-radius:${ph ? 26 : 12}px;display:block" src="data:image/png;base64,${readFileSync(`${OUT}/${k}.png`).toString('base64')}"></div>`).join('')}</body>`)
  await p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); await p.close()
}))
await b.close()
