// P1244: clicks through the Team page on the sample portal. node scripts/p1244-flows.mjs <phone|desktop>
import { chromium } from 'playwright'
const phone = process.argv[2] === 'phone', base = 'http://localhost:5244'
const b = await chromium.launch(); const vp = { viewport: phone ? { width: 360, height: 780 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone }
const errs = []; let bad = 0
const ok = (n, x, more = '') => { if (!x) bad++; console.log(x ? 'ok  ' : 'FAIL', n, x ? '' : more) }
const run = (name, q, fn, wait = '.t44') => async () => {
  const p = await b.newPage(vp); p.setDefaultTimeout(8000); p.on('pageerror', e => errs.push(`${name}: ${e.message}`)); p.on('console', m => m.type() === 'error' && !/Failed to load|net::/.test(m.text()) && errs.push(`${name}: ${m.text().slice(0, 200)}`))
  try { await p.goto(`${base}${q}`, { waitUntil: 'load' }); if (wait) await p.waitForSelector(wait, { timeout: 20000 }); await p.waitForTimeout(500); await fn(p) } catch (e) { bad++; console.log('FAIL', name, e.message.split('\n')[0]) }
  await p.close()
}
const T = '/template/team?agency=house', cnt = p => p.evaluate(() => document.querySelector('.t44').dataset.people)
const text = (p, s = 'body') => p.locator(s).first().innerText()
const sheet = '.tp-sheet, .t59-sheet, [role=dialog]'
const jobs = [
  run('old link', `${T}&tab=tracker&person=t18`, async p => { ok('old link opens one person', await p.locator('[data-agent-drawer]').count() + await p.locator('[data-tracker-person]').count() > 0); ok('one drawer only', await p.locator('[role=dialog]').count() === 1, await p.locator('[role=dialog]').count()) }),
  run('guess', `${T}&person=t18`, async p => { ok('guess: Check this first', await p.locator('[data-check-step]').count() === 1); await p.click('[data-step-right]'); await p.waitForTimeout(400); ok('guess: settled', await p.locator('[data-check-step]').count() === 0) }),
  run('same yes', T, async p => {
    const n = +await cnt(p); let hit = null
    for (const v of ['new', 'lic']) { await p.click(`[data-view-tab=${v}]`); await p.waitForTimeout(150); const r = p.locator('.t30t-r[data-person]').filter({ hasText: 'Same person?' }).first(); if (await r.count()) { hit = r; break } }
    ok('same: a row asks', !!hit); await hit.click(); await p.waitForTimeout(400); await p.locator('[data-same-yes]').first().click(); await p.waitForTimeout(300)
    if (await p.locator('[data-same-join]').count()) await p.locator('[data-same-join]').first().click(); await p.waitForTimeout(600); ok('same: yes makes one row fewer', +await cnt(p) === n - 1, `${n} -> ${await cnt(p)}`) }),
  run('same no', T, async p => {
    const n = +await cnt(p)
    for (const v of ['new', 'lic']) { await p.click(`[data-view-tab=${v}]`); await p.waitForTimeout(150); const r = p.locator('.t30t-r[data-person]').filter({ hasText: 'Same person?' }).first(); if (await r.count()) { await r.click(); break } }
    await p.waitForTimeout(400); const q = await p.locator('[data-same]').count(); await p.locator('[data-same-no]').first().click(); await p.waitForTimeout(500); ok('same: no drops the question, keeps both', await p.locator('[data-same]').count() === q - 1 && +await cnt(p) === n) }),
  run('add', T, async p => {
    await p.click('[data-add-open]'); await p.waitForTimeout(250); const items = await p.locator('[data-add]').evaluateAll(l => l.map(e => e.dataset.add)); console.log('     add menu:', items.join(', ')); ok('add: menu', items.length >= 4, items)
    for (const k of items) { if (!await p.locator(`[data-add=${k}]`).count()) await p.click('[data-add-open]'); await p.waitForTimeout(150); await p.click(`[data-add=${k}]`); await p.waitForTimeout(500); ok(`add: ${k} opens a sheet`, await p.locator('[role=dialog]').count() === 1, await p.locator('[role=dialog]').count()); await p.keyboard.press('Escape'); await p.waitForTimeout(500); ok(`add: ${k} closes`, await p.locator('[role=dialog]').count() === 0) } }),
  run('gear', T, async p => { for (const k of ['rules', 'training']) { await p.click('[data-settings-open]'); await p.waitForTimeout(350); await p.click(`[data-gear=${k}]`); await p.waitForTimeout(500); ok(`gear: ${k}`, await p.locator('[role=dialog]').count() >= 1 && !/Tracker/.test(await text(p))); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('.t44'); await p.waitForTimeout(400) } }),
  run('remembers', T, async p => { await p.click('[data-view-tab=new]'); await p.waitForTimeout(200); await p.reload(); await p.waitForSelector('.t44'); ok('remembers the last view', await p.locator('.t44').getAttribute('data-view') === 'new') }),
  run('listen', T, async p => { await p.click('[data-view-tab=lic]'); await p.locator('.t30t-r[data-person]').filter({ hasText: /On a call/ }).first().click(); await p.waitForTimeout(500); ok('listen button on a call', await p.locator('[data-listen]').count() >= 1) }),
  run('moves over', T, async p => {
    // someone at NPN + fingerprints, ticked while the page is open
    await p.click('[data-view-tab=new]'); const r = p.locator('.t30t-r[data-person]').filter({ hasText: /NPN/ }).first(); const id = await r.getAttribute('data-person'); await r.click(); await p.waitForTimeout(500)
    await p.locator('[data-move=contracting]').first().click(); await p.waitForTimeout(700)
    const c = await p.locator('[role=dialog]').count(); ok('move: the person stays open', c === 1, c); await p.keyboard.press('Escape'); await p.waitForTimeout(500)
    await p.click('[data-view-tab=new]'); const a = await p.locator(`.t30t-r[data-person="${id}"]`).count(); await p.click('[data-view-tab=lic]'); await p.waitForTimeout(200); ok('move: left one view, is in the other', a === 0 && await p.locator(`.t30t-r[data-person="${id}"]`).count() === 1) }),
  run('agency', '/template/team?agency=active', async p => { ok('agency: plain list, no steps', await p.locator('[data-view-tab]').count() === 0 && await p.locator('.t30t-r').count() > 0); ok('agency: no step words', !/off track|Contracting/.test(await text(p))) }),
  run('member', '/template/team?teammember=house', async p => { ok('member: no agents list, no steps, no Add', await p.locator('.t44, [data-add-open], [data-view-tab]').count() === 0); ok('member: no steps words', !/off track|Getting licensed/.test(await text(p))); ok('member: no trend', !/Last 30 days AP/i.test(await text(p))) }, null),
  run('leader', T, async p => { await p.click('[data-view-tab=lic]'); const r = p.locator('.t30t-r[data-status=lead]'); const n = await r.count(); ok('leaders are in Licensed with a tag', n > 0 && /Leader/.test(await r.first().innerText()), n); const last = await p.locator('.t30t-r[data-person]').last().getAttribute('data-person'); void last }),
]
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()() })) // three pages at a time
console.log('bad', bad, 'errors', errs.length, [...new Set(errs)].slice(0, 6)); await b.close()
