// P1246 click-through on the sample: Marcus checks in, asks for help, fills in his info; Casey fills some in, can't agree for him,
// sends the portal, makes him an agent and back. node scripts/p1246-walk.mjs
import { chromium } from 'playwright'
const T = 'http://localhost:5246/template', b = await chromium.launch(); let bad = 0
const ok = (n, v) => { if (!v) bad++; console.log(v ? 'ok ' : 'BAD', n) }
const open = async (u, phone) => { const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: !!phone, isMobile: !!phone, reducedMotion: 'reduce' }); const p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.goto(T + u, { timeout: 60000 }); return p }
const text = p => p.evaluate(() => document.body.innerText)
const has = async (p, re) => { try { await p.waitForFunction(s => new RegExp(s).test(document.body.innerText), re.source, { timeout: 5000 }); return true } catch { return false } }
const walks = [false, true].flatMap(ph => [
  async () => { const p = await open('/recruit/first', ph), w = ph ? 'phone' : 'desk'; await p.getByRole('button', { name: /Let’s start/ }).click(); ok(`${w}: first task is his info`, await has(p, /Tell us about you/))
    await p.getByRole('button', { name: 'Add my info' }).click(); ok(`${w}: opens his name`, await has(p, /What’s your name\?/)); await p.getByRole('button', { name: /^Next/ }).click(); ok(`${w}: next question`, await has(p, /Where do you live\?/))
    for (const [k, v] of [['street', '418 Pecan St'], ['city', 'Austin'], ['zip', '78702']]) { await p.locator(`[data-f="${k}"]`).fill(v); await p.locator(`[data-f="${k}"]`).blur() } ok(`${w}: says saved`, await has(p, /Saved/))
    await p.getByRole('button', { name: /^Next/ }).click(); await p.locator('[data-f="email"]').fill('marcus.dunn.vtr@example.com'); await p.locator('[data-f="email"]').blur(); await p.getByRole('button', { name: /^Next/ }).click(); await p.getByRole('button', { name: /^Next/ }).click(); await p.locator('[data-agree]').click(); ok(`${w}: agreed`, await has(p, /You said yes/))
    if (ph) await p.keyboard.press('Escape'); await p.getByRole(ph ? 'button' : 'link', { name: 'Today', exact: true }).click(); ok(`${w}: then the course`, await has(p, /Start the course/)); ok(`${w}: no errors`, !p.errs.length) },
  async () => { const p = await open('/recruit/behind', ph), w = ph ? 'phone' : 'desk'; await p.locator('[data-say="finished"]').click(); ok(`${w}: one of two done, one to go`, await has(p, /One more today keeps you catching up/)); await p.locator('[data-say="finished"]').click(); ok(`${w}: both done`, await has(p, /Chapter 6 done/))
    const q = await open('/recruit/day5', ph); await q.locator('[data-say="stuck"]').click(); ok(`${w}: stuck asks what’s in the way`, await has(q, /What’s in the way\?/)); await q.getByRole('radio', { name: 'No test dates near me' }).click(); await q.getByRole('button', { name: 'Send it' }).click(); ok(`${w}: leader told`, await has(q, /Sent to Casey Rivers/)); ok(`${w}: one task on Today`, await q.locator('.r46-one:visible').count() === 1) },
  async () => { const p = await open('/recruit/first/info/share?as=leader', ph), w = ph ? 'phone' : 'desk'; ok(`${w}: Casey can’t agree`, await p.locator('[data-agree]').count() === 0 && await has(p, /Only Marcus can say yes/))
    const q = await open('/recruit/first/info/live?as=leader', ph); await q.locator('[data-f="city"]').fill('Austin'); await q.locator('[data-f="city"]').blur(); await q.waitForTimeout(2100); ok(`${w}: says Casey filled it in`, /Casey filled this in/.test(await text(q))) },
  async () => { const p = await open('/team?agency=house&tab=agents&person=m1&marcus=ready', ph), w = ph ? 'phone' : 'desk'; await p.locator('[data-make]').click(); await p.locator('[data-make-yes]').click(); ok(`${w}: is an agent`, await has(p, /Marcus is an agent now/)); await p.getByRole('button', { name: /a recruit again/ }).click(); ok(`${w}: and back`, await has(p, /Marcus is ready/)) },
  async () => { const p = await open('/team?agency=house&tab=agents&person=m1&marcus=new', ph), w = ph ? 'phone' : 'desk'; await p.locator('[data-send]').click(); await p.getByRole('button', { name: 'Send', exact: true }).click(); ok(`${w}: sent words`, await has(p, /check Promotions or spam/))
    const q = await open('/team?agency=house&tab=agents&person=m1&marcus=almost', ph); ok(`${w}: missing 4 things, no button`, await has(q, /4 things left/) && await q.locator('[data-make]').count() === 0)
    const r = await open('/team?agency=house&tab=agents&person=t2', ph); ok(`${w}: everyone else unchanged`, await has(r, /What Malik needs next/) && await r.locator('.l46').count() === 0) },
])
await Promise.all(walks.map(f => f().catch(e => { bad++; console.log('BAD', e.message.split('\n').slice(0, 2).join(' ')) })))
await b.close(); console.log(bad ? `${bad} BAD` : 'all good'); process.exitCode = bad ? 1 : 0
