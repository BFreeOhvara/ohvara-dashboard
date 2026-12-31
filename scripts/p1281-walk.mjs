// P1281: the old policy question at the sale and the call that books itself, in a real browser on sample data. 390 and 1440, light and dark.
//   node scripts/p1281-walk.mjs <address of a served build> <pictures folder> [390 or 1440]
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const [base, OUT, only] = process.argv.slice(2); mkdirSync(OUT, { recursive: true })
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 420)) } }
const b = await chromium.launch()
async function walk(W, theme) {
  const phone = W < 768, at = `${W}-${theme}`
  const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] })
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(4000)
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  p.on('pageerror', e => errs.push(e.message))
  const text = async s => (await p.locator(s).first().innerText()).replace(/\s+/g, ' ')
  const part = async (name, fn) => { try { await fn() } catch (e) { ok(`${at} ${name}`, false, e.message.split('\n').slice(0, 4).join(' ')); await p.screenshot({ path: `${OUT}/FAIL-${name.replace(/\W+/g, '-')}-${at}.png` }).catch(() => {}) } }
  const shot = async (k, scope) => {
    await p.waitForTimeout(350)
    const r = await p.evaluate(sc => { const all = s => [...document.querySelectorAll(s)].filter(e => e.offsetParent && e.getBoundingClientRect().height > 0), q = t => sc.split(',').map(s => `${s} ${t}`).join(',')
      return { side: document.documentElement.scrollWidth - innerWidth, out: all(q('*')).filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && !e.closest('[class*=days],[class*=scroll]') }).map(e => e.className || e.tagName).slice(0, 5),
        small: all(`${q('button')},${q('a')}`).filter(e => !e.closest('.o50-top') && e.getBoundingClientRect().height < 39.5).map(e => `${e.innerText || e.ariaLabel} ${Math.round(e.getBoundingClientRect().height)}`).slice(0, 6) } }, scope)
    ok(`${at} ${k}: fits`, r.side <= 1 && !r.out.length && !(phone && r.small.length), r)
    await p.screenshot({ path: `${OUT}/${k}-${at}.png` })
  }
  const seg = (box, word) => p.locator(box).getByRole('radio', { name: word, exact: true }).first().click()
  const day = k => { const d = new Date(); d.setDate(d.getDate() + k); return d.toLocaleDateString('en-CA') }
  const pickCarrier = async (label, word) => { await p.locator(`button[aria-label^="${label}:"]`).last().click(); await p.waitForTimeout(200); await p.keyboard.type(word); await p.waitForTimeout(250); await p.keyboard.press('Enter'); await p.waitForTimeout(150) }

  await part('the form', async () => {
    await p.goto(`${base}/template?deals=new`); await p.waitForSelector('[data-deal-form]'); const ask = '[data-deal-form] [data-old-ask]'
    ok(`${at} it asks, last`, /Do they have an old policy to cancel\?/.test(await text(ask)))
    ok(`${at} it's the last question`, await p.evaluate(() => { const a = document.querySelector('[data-old-ask]').getBoundingClientRect(), all = [...document.querySelectorAll('[data-deal-form] input')].filter(e => e.offsetParent && !e.closest('[data-old-ask]')); return all.every(e => e.getBoundingClientRect().top < a.top) }))
    await p.locator('[data-deal="first"]').fill('Zoe'); await p.locator('[data-deal="last"]').fill('Quill'); await p.locator('[data-deal="ap"]').fill('1200'); await pickCarrier('Carrier', 'Americo'); await p.getByRole('radio', { name: /^Approved/ }).first().click(); await p.locator('[data-deal="draft"]').fill(day(6))
    await p.locator('[data-deal-send]').click(); await p.waitForSelector('[data-deal-bad]'); ok(`${at} it's required`, /old policy|Yes or No/i.test(await text('[data-deal-bad]')), await text('[data-deal-bad]'))
    await seg(ask, 'Yes'); await p.waitForTimeout(500); ok(`${at} Yes opens carrier and best time`, /Who is the old policy with\?.*Best time to call them/.test(await text(ask)), await text(ask))
    await p.locator('[data-deal-send]').click(); ok(`${at} the old carrier is needed`, /old/i.test(await text('[data-deal-bad]')), await text('[data-deal-bad]'))
    await pickCarrier('Old carrier', 'Aflac'); await p.locator('[data-deal-send]').click(); ok(`${at} a phone is needed`, /phone/i.test(await text('[data-deal-bad]')), await text('[data-deal-bad]'))
    await p.locator('[data-deal="phone"]').fill('5125550147'); await seg(ask, 'Evening'); await p.waitForSelector('[data-old-line="booked"]')
    const t = await text('[data-old-line="booked"]'); ok(`${at} the time shows before saving`, /You call Zoe .*(AM|PM)/.test(t), t)
    await p.locator(ask).scrollIntoViewIfNeeded(); await p.locator('[data-old-change]').scrollIntoViewIfNeeded(); await shot('1-ask', '[data-old-ask]')
    await p.locator('[data-old-change]').click(); await p.waitForSelector('[data-old-pick]'); await p.locator('[data-old-pick]').scrollIntoViewIfNeeded(); await shot('2-change', '[data-old-ask]'); await p.locator('[data-old-change]').click()
    await seg(ask, 'No'); await p.waitForTimeout(200); ok(`${at} No closes it`, !/Best time/.test(await text(ask))); await seg(ask, 'Yes'); await p.waitForTimeout(500)
    ok(`${at} one blue button`, await p.locator('[data-deal-form] .tp-primary:visible, .sd-foot .tp-primary:visible').count() <= 1)
    await p.locator('[data-deal-send]').click(); await p.waitForSelector('[data-deal-sent]'); await p.waitForSelector('[data-sent-old]'); const s = await text('[data-sent-old]'); ok(`${at} sent: the call and the text`, /You call Zoe/.test(s) && /Zoe/.test(s), s)
    if (phone) { const h = await p.locator('[data-sent-old] [data-old-text]').getAttribute('href'); ok(`${at} opens their messages app`, /^sms:\+?1?5125550147\?&body=Hi%20Zoe/.test(h), h) } else { await p.locator('[data-sent-old] [data-old-copy]').click(); await p.waitForTimeout(250); ok(`${at} copies the words`, /^Hi Zoe/.test(await p.evaluate(() => navigator.clipboard.readText()))) }
    await p.locator('[data-sent-old]').scrollIntoViewIfNeeded(); await shot('3-sent', '[data-sent-old]')
  })
  await part('waiting', async () => {
    await p.goto(`${base}/template?deals=new`); await p.waitForSelector('[data-deal-form]'); await p.getByRole('radio', { name: /Waiting/ }).first().click(); await seg('[data-old-ask]', 'Yes'); await p.waitForSelector('[data-old-line="waiting"]'); ok(`${at} waiting: books once approved`, /once the new policy is approved/.test(await text('[data-old-line]')))
  })
  await part('cards', async () => {
    await p.goto(`${base}/template/clients?old=on&products=leads`); await p.waitForSelector('[data-old]'); await p.waitForTimeout(300)
    ok(`${at} no "Coming soon"`, !/Coming soon/.test(await p.locator('[data-old-list], [data-old]').allInnerTexts().then(a => a.join(' '))))
    await p.goto(`${base}/template/clients?old=1&products=leads`); await p.waitForSelector('[data-old-list]'); const card = id => `[data-old-id="${id}"]`
    let t = await text(card('o8')); ok(`${at} the day before: asks`, /first payment go through\?/.test(t) && /Yes/.test(t) && /Not yet/.test(t), t)
    await p.locator(card('o8')).scrollIntoViewIfNeeded(); await shot('4-asks', '[data-old-list]')
    t = await text(card('o9')); ok(`${at} three times not paid: they pick`, await p.locator(`${card('o9')} [data-old-why]`).count() === 1, t); await p.locator(card('o9')).scrollIntoViewIfNeeded(); await shot('5-pick', '[data-old-list]')
    await p.locator(`${card('o8')} [data-old-notyet]`).click(); await p.waitForTimeout(600); if (!await p.locator(card('o8')).count()) { await p.locator('[data-old-fold="wait"] > button').click(); await p.waitForTimeout(250) } t = await text(card('o8')); ok(`${at} Not yet: it stops asking and is moved`, !/first payment go through\?/.test(t), t)
    t = await text(card('o1')); ok(`${at} safe: the call, It's cancelled, Didn't answer`, /You call/.test(t) && /It.s cancelled/.test(t) && /Didn.t answer/.test(t), t); await p.locator(card('o1')).scrollIntoViewIfNeeded(); await shot('6-call', '[data-old-list]')
    const was = await text(`${card('o1')} [data-old-when]`); await p.locator(`${card('o1')} [data-old-noanswer]`).click(); await p.waitForTimeout(500); t = await text(`${card('o1')} [data-old-when]`); ok(`${at} Didn't answer moves it`, t !== was, [was, t])
    await p.locator(`${card('o1')} [data-old-more]`).click(); await p.locator('[data-old-off]').click(); await p.waitForTimeout(500); ok(`${at} it comes off the calendar`, await p.locator(`${card('o1')} [data-old-when]`).count() === 0, await text(card('o1')))
    await p.locator(`${card('o1')} [data-old-more]`).click(); ok(`${at} and can be booked again`, await p.locator('[data-old-book]').count() === 1)
  })
  await part('calendar', async () => {
    await p.goto(`${base}/template/calendar?old=on&products=leads`); await p.waitForTimeout(900); await shot('7-calendar', 'main'); const all = await p.getByText(/Rosa/).all(); let e; for (const x of all) { const r = await x.boundingBox(); if (r && r.x >= 0 && r.x < W && r.y > 0 && r.y < 800) e = x } await e.click(); await p.waitForSelector('[data-old-drawer]'); ok(`${at} the calendar opens its card`, /Rosa/.test(await text('[data-old-drawer]'))); await shot('8-drawer', '[data-old-drawer]')
  })
  await part('overview', async () => {
    await p.goto(`${base}/template?old=on&products=leads`); await p.waitForTimeout(900); ok(`${at} it's on Overview under their name`, await p.getByText(/Rosa/).count() > 0); await p.screenshot({ path: `${OUT}/9-overview-${at}.png` })
  })
  await part('link', async () => {
    await p.goto(`${base}/template?oldask=sample-lead-1`); await p.waitForTimeout(700); ok(`${at} Athena's link asks`, await p.locator('[data-old-ask-drawer]').count() === 1 || await p.locator('[data-old-gone]').count() === 1); await shot('10-link', '[data-old-ask-drawer]')
  })
  for (const [k, plan] of [['blank', ''], ['cancel', 'Cancel it'], ['keep', 'Keep']]) await part(`call sheet ${k}`, async () => {
    await p.goto(`${base}/template/leads?products=leads`); await p.waitForSelector('[data-sheet-tools]'); await p.waitForTimeout(400); const cs = p.locator('.cs'), f = k => cs.locator(`[data-f="${k}"]`)
    const pick = async (box, name) => { await box.locator('button').first().click(); await p.locator('.fx-sel-layer input').first().fill(name); await p.locator('[role="option"]', { hasText: name }).first().click(); await p.waitForTimeout(250) }
    await p.locator('[data-sheet-tools] button').first().click(); await cs.waitFor(); if (!await f('name').count()) await cs.getByText('New call').last().click()
    await f('name').locator('input').fill('Gus Reed'); await f('phone').locator('input').first().fill('4045550199')
    if (plan) { await f('replacing').getByText('Yes', { exact: true }).click(); await pick(f('old_carrier'), 'Globe Life'); await f('old_plan').getByText(plan).first().click() }
    await cs.locator('[data-sheet-sold]').click(); await cs.locator('[data-sold-ap]').fill('1176'); await pick(cs.locator('.tp-field', { hasText: 'Carrier' }).first(), 'Transamerica'); await cs.locator('[data-sold-draft]').fill(day(4)); await cs.getByText('Approved', { exact: true }).click()
    const ask = cs.locator('[data-old-ask]')
    if (k === 'keep') return ok(`${at} keeping it: nothing asked`, await ask.count() === 0)
    const t = (await ask.innerText()).replace(/\s+/g, ' '); ok(`${at} sheet ${k}: asks only what's missing`, k === 'blank' ? /Do they have an old policy/.test(t) : !/Do they have|Who is the old/.test(t) && /Best time/.test(t), t)
    if (k === 'blank') { await cs.locator('[data-sold-save]').click(); ok(`${at} the sheet needs an answer`, /old policy|Yes or No/i.test(await text('.cs-bad')), await text('.cs-bad')); await ask.getByRole('radio', { name: 'Yes', exact: true }).click(); await pick(ask.locator('.tp-field', { hasText: 'Who is' }), 'Globe Life') }
    await ask.getByRole('radio', { name: 'Morning' }).click(); await cs.locator('[data-old-line="booked"]').waitFor(); await ask.scrollIntoViewIfNeeded(); if (k === 'blank') await shot('11-sheet', '.cs [data-old-ask]')
    await cs.locator('[data-sold-save]').click(); await cs.locator('[data-old=wait]').waitFor(); const d = (await cs.locator('[data-old=wait]').innerText()).replace(/\s+/g, ' '); ok(`${at} sheet ${k}: sold, with its call`, /You call Gus/.test(d), d)
  })
  ok(`${at} nothing broke on the page`, !errs.length, errs); await c.close()
}
await Promise.all([[390, 'light'], [390, 'dark'], [1440, 'light'], [1440, 'dark']].filter(a => !only || String(a[0]) === only).map(a => walk(...a)))
await b.close(); console.log(`${n - bad} of ${n} good`)
