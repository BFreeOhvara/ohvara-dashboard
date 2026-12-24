// P1238 pictures and measures: ideas through Athena, on sample data. node scripts/p1238-pics.mjs <outDir>
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true }); const B = 'http://localhost:5238'
const drawer = async p => { await p.click('[data-idea="i1"]'); await p.waitForSelector('.i38-read') }
const no = async p => { await p.click('[data-idea="i2"]'); await p.click('button:has-text("Not now"):visible >> nth=-1'); await p.waitForSelector('.i38-text') }
const SHOTS = {   // address, phone, theme, what to wait for, then
  good: ['/template/?a1235=i-good', 1, 'light', '.a35'], exists: ['/template/?a1235=i-exists', 1, 'light', '.a35'], weak: ['/template/?a1235=i-weak', 1, 'dark', '.a35'], news: ['/template/?a1235=i-news', 1, 'light', '.a35'], list: ['/template/?a1235=i-list', 1, 'dark', '.a38-list'],
  page: ['/preview/admin/ideas', 0, 'light', '[data-ideas]'], read: ['/preview/admin/ideas', 0, 'dark', '[data-ideas]', drawer], no: ['/preview/admin/ideas', 0, 'light', '[data-ideas]', no],
  'page-phone': ['/preview/admin/ideas', 1, 'light', '[data-ideas]'], 'read-phone': ['/preview/admin/ideas', 1, 'dark', '[data-ideas]', drawer],
}
const SHEETS = { '1-leader-phone': [['good', 'A good idea: two questions, then she reads it back'], ['exists', 'Already there: she changes it on a tap. Vague: she asks'], ['weak', 'She says what worries her. “Send it anyway” works'], ['news', 'What happened to it, and a bug'], ['list', 'The team’s ideas, inside Athena']],
  '2-brayden-computer': [['page', 'Strongest first, broken things on top'], ['read', 'Tap one to read it'], ['no', 'Not now: you check the words first']], '3-brayden-phone': [['page-phone', 'The same page on your phone'], ['read-phone', 'Reading one']] }
const b = await chromium.launch(); const only = process.argv[3]?.split(',')
await Promise.all(Object.entries(SHOTS).filter(([k]) => !only || only.includes(k)).map(async ([k, [u, ph, theme, wait, then]]) => { try {
  const c = await b.newContext({ viewport: ph ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!ph, hasTouch: !!ph, deviceScaleFactor: ph ? 1.5 : 1, reducedMotion: 'reduce', colorScheme: theme })
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const p = await c.newPage(); const err = []; p.on('pageerror', e => err.push(e.message))
  await p.goto(B + u, { timeout: 60000 }); await p.waitForSelector(wait, { timeout: 45000 }); if (then) await then(p); await p.waitForTimeout(1200)
  const m = await p.evaluate(() => {
    const roots = [...document.querySelectorAll('.a35, [data-ideas], .tp-sheet')]; const all = roots.flatMap(r => [...r.querySelectorAll('*')])
    return { page: document.documentElement.scrollWidth - innerWidth, theme: document.documentElement.dataset.theme,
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
