// P1239 — the sample portal: the agent's yes, the leader's four people and the admin's drawer, on phone and computer, light and dark. Sizes, overflow and
// every button; pictures go to the folder. No server, nothing sent.   npm run build ; node scripts/p1239-walk.mjs <folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const OUT = process.argv[2] || 'qa/p1239', PORT = 5239, B = `http://localhost:${PORT}`; mkdirSync(OUT, { recursive: true })
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.json': 'application/json' }
const srv = createServer((q, r) => { let f = join('dist', decodeURIComponent(new URL(q.url, B).pathname)); if (!existsSync(f) || !extname(f)) f = 'dist/index.html'; r.writeHead(200, { 'Content-Type': T[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 400)) } }
const br = await chromium.launch()
const fits = async (p, w) => {
  const r = await p.evaluate(() => { const o = [], W = innerWidth; for (const e of document.querySelectorAll('.f39 *, .f39-mine *, .f39-need *, .f39-nudge')) { const b = e.getBoundingClientRect(); if (b.width && (b.right > W + 1 || b.left < -1)) o.push(`${e.tagName} ${e.className} ${Math.round(b.right)}`) } const s = [...document.querySelectorAll(':is(.f39, .f39-mine, .f39-need) :is(button, a), .f39-nudge')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.height < 43.5 && !e.matches('.tp-switch') }).map(e => `${e.className}|${e.textContent.slice(0, 20)} ${Math.round(e.getBoundingClientRect().height)}`); return { wide: document.documentElement.scrollWidth > W + 1, o: o.slice(0, 4), s: s.slice(0, 6) } })
  ok(`${w}: nothing runs off`, !r.wide && !r.o.length, r); if (innerPhone(p)) ok(`${w}: buttons are big enough`, !r.s.length, r.s)
}
const innerPhone = p => p.viewportSize().width < 700
const text = p => p.evaluate(() => document.body.innerText)
for (const [w, h] of [[390, 844], [1440, 900]]) for (const theme of ['light', 'dark']) {
  const cx = await br.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: theme }), tag = `${w}-${theme}`
  await cx.addInitScript(t => { try { for (const k of ['ohvara-theme', 'theme', 'ov-theme', 'agent-theme']) localStorage.setItem(k, t) } catch { /* fine */ } }, theme)
  const page = async u => { const p = await cx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(B + u); return p }
  const shot = (p, k) => p.screenshot({ path: `${OUT}/${k}-${tag}.png` })
  // the agent
  let p = await page('/template/recruit/form/today?forms=1'); await p.waitForSelector('[data-forms-nudge]'); await p.waitForTimeout(900); await fits(p, `${tag} today`); await shot(p, 'today')
  await p.click('[data-forms-nudge]'); await p.waitForSelector('[data-forms-yes]'); await p.waitForTimeout(500); await fits(p, `${tag} forms`); await shot(p, 'forms')
  ok('it lists five, by name', await p.locator('[data-my-form]').count() === 5); ok('who gets it', /Who gets it: Eterna/.test(await text(p)))
  await p.click('[data-forms-yes]'); await p.waitForSelector('[data-take-back="upline"]'); ok('one yes covers them all', await p.locator('[data-state="yes"]').count() === 3 && await p.locator('[data-my-form][data-state="done"]').count() === 2, await p.locator('[data-my-form]').evaluateAll(l => l.map(e => e.dataset.state)))
  await p.click('[data-take-back="orientation"]'); await p.waitForSelector('[data-yes-after-all="orientation"]'); ok('and each one can be taken back', true); await p.click('[data-yes-after-all="orientation"]'); await p.waitForTimeout(300); await shot(p, 'forms-yes'); ok('the agent’s page has no errors', !p.errs.length, p.errs); await p.close()
  p = await page('/template/recruit/form/info/forms?as=leader&forms=1'); await p.waitForSelector('[data-my-forms]'); ok('a leader can’t say yes', /Only Marcus can say yes/.test(await text(p)) && !await p.$('[data-forms-yes]')); await p.close()
  p = await page('/template/recruit/form/today'); await p.waitForSelector('[data-one]'); ok('off: nothing about forms', !await p.$('[data-forms-nudge]') && !/Forms we send/.test(await text(p))); await p.close()
  // the leader
  p = await page('/template/team?agency=house&tab=agents&forms=1'); await p.waitForSelector('[data-forms-need]'); await p.waitForTimeout(700); await fits(p, `${tag} agents`); await shot(p, 'agents'); ok('three need her', await p.getAttribute('[data-forms-need]', 'data-forms-need') === '3', await text(p).then(t => t.slice(0, 500)))
  await p.click('[data-need-form="orientation:check"]'); await p.waitForSelector('[data-form-picture]'); await p.waitForTimeout(700); await p.locator('[data-person-forms]').scrollIntoViewIfNeeded(); await fits(p, `${tag} check`); await shot(p, 'check')
  await p.click('[data-answers]'); ok('every answer is there', await p.locator('[data-form-answers] li').count() === 12, await p.locator('[data-form-answers] li').count()); await p.click('[data-send-form]'); await p.waitForSelector('[data-form="orientation"][data-state="bot"]'); ok('sent to the bot', true); await p.keyboard.press('Escape'); await p.close()
  p = await page('/template/team?agency=house&tab=agents&forms=1&person=t13'); await p.waitForSelector('[data-ask]'); await p.waitForTimeout(700); await p.locator('[data-person-forms]').scrollIntoViewIfNeeded(); await fits(p, `${tag} questions`); await shot(p, 'questions'); ok('nine lines, none picked', await p.locator('[data-ask]').count() === 9 && await p.locator('[data-ask] [aria-checked="true"]').count() === 0); ok('save waits for a tap', await p.isDisabled('[data-save-answers]'))
  for (const f of await p.locator('[data-ask]').all()) await f.locator('[role=radio]').last().click(); await p.click('[data-save-answers]'); await p.waitForSelector('[data-form="upline"][data-state="ready"]'); ok('ready for the bot', true); await p.close()
  p = await page('/template/team?agency=house&tab=agents&forms=1&person=t7'); await p.waitForSelector('[data-not-there]'); await p.waitForTimeout(700); await p.locator('[data-form="state_proof"]').scrollIntoViewIfNeeded(); await fits(p, `${tag} by hand`); await shot(p, 'hand'); ok('it warns first', /Check with Eterna/.test(await text(p))); await p.click('[data-not-there]'); await p.click('[data-bot-again]'); await p.waitForSelector('[data-form="state_proof"]:not([data-state="hand"])'); await p.close()
  p = await page('/template/team?agency=house&tab=agents&forms=1&person=t2'); await p.waitForSelector('[data-person-forms]'); ok('a no is said', /they’ll send it/.test(await text(p))); await p.locator('[data-form="upline"] .f39-row').click(); ok('what it waits for', /Academy exam/.test(await text(p))); ok('no errors', !p.errs.length, p.errs); await p.close()
  // the admin's switch, key and which ones go by themselves
  p = await page('/preview/admin/agents?tab=tracker&forms=1'); await p.locator('[data-gear-open], [aria-label="Team settings"], [data-gear]').first().click(); await p.click('[data-gear="forms"]'); await p.waitForSelector('[data-forms-admin]'); await p.waitForTimeout(700); await fits(p, `${tag} admin`); await shot(p, 'admin')
  ok('the upline form has no switch', await p.locator('[data-auto="upline"] [role="switch"]').count() === 0 && await p.locator('[data-auto="orientation"] [role="switch"]').count() === 1 && await p.locator('[data-auto="state_proof"] [role="switch"]').count() === 0)
  await p.click('[data-forms-newkey]'); await p.getByRole('button', { name: 'Yes, new key' }).click(); await p.waitForSelector('[data-forms-key]'); await fits(p, `${tag} key`); ok('the key shows once', /OHVARA_FORMS_KEY/.test(await text(p)))
  await p.locator('.e37 button[role="combobox"], .e37 [aria-haspopup="listbox"]').first().click(); await p.locator('[role="option"]', { hasText: 'Saint Imperial' }).click(); await p.waitForSelector('[data-where="real"]'); await p.locator('[role="switch"][aria-label="Fill in new agents’ forms"]').click(); await p.waitForSelector('[data-forms-real-on]'); ok('real forms ask first', true); ok('the admin’s page has no errors', !p.errs.length, p.errs); await p.close()
  await cx.close()
}
srv.close(); await br.close(); console.log(`${n - bad} of ${n} checks passed`); process.exit(bad ? 1 : 0)
