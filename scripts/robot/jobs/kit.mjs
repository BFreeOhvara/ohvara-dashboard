// P1248: what every job is made of. A job is one thing a person does in Ohvara, start to finish: a robot does it on the page like they would,
// then the database is asked whether it really happened. Jobs live in this folder, one file per area; index.mjs lists them.
//
//   export const jobs = { sold: { area: 'leads', does: 'marks a call sheet Sold', async run(ctx, wide) { ... } } }
//
// Every job runs twice, on a computer (1280) and a phone (390), so it makes its own lead, client or recruit each time instead of counting on
// one another job may have used. Name everything "Robot ..." and never write a real phone number: phone() gives one nobody has.
// A failure is said in a person's words: what they did (step), and what they saw.
import { FROZE, HOME, answers, awake, copyWas, gist, lagging, plain, read, scrub, settle, sleep, tooSlow, waits } from '../lib.mjs'

export { HOME, addClient, addLead, dayOf, inDays, phone, plain, read, scrub, settle, sleep } from '../lib.mjs'
export const PHONE = 390, COMPUTER = 1280
export const small = wide => wide < 768
export const Size = wide => small(wide) ? 'Phone' : 'Desk'          // for names: "Robot Sol Phone"
export const near = (iso, days) => Math.abs(Date.parse(iso) - Date.now() - days * 864e5) < 1.5 * 864e5

// Ends the job: what the person saw instead. late: it didn't come in time. When the copy was slow at that very moment (lagging, lib.mjs), that's no
// proof, and the job is done once more.
export const no = (saw, late = false) => { throw Object.assign(new Error(saw), { saw, late }) }
export const must = (ok, saw) => { if (!ok) no(saw) }

// ── using a page ──
// What the portal itself says is wrong, if anything.
export const trouble = page => page.evaluate(() => [...document.querySelectorAll('.ov-crash, .tp-note-toast.is-bad, .cs-bad, .sl-err, [data-save="error"], [data-part-failed], .dz-err')]
  .filter(e => e.getClientRects().length).map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)[0] || '').catch(() => '')
// Waits for something to be true. A message saying it went wrong ends the wait at once, in the portal's own words. While the page is still catching
// up with a slow copy it waits longer, like a person would, so that "it never came" is really so.
const enough = (page, from, ms) => Date.now() - from > ms && !(page && waits(page) && Date.now() - from < ms + 35e3)
export async function until(page, missing, test, ms = 25e3) {
  for (const from = Date.now(); ; await sleep(150)) {
    const over = enough(page, from, ms)   // before the last look, so that what just came in still counts
    if (await test().catch(() => false)) return
    const bad = await trouble(page); if (bad) no(`"${bad.slice(0, 160)}"`, true)
    if (over) no(missing, true)
  }
}
export const shows = (page, css, missing, ms) => until(page, missing, () => page.locator(css).first().isVisible(), ms)
export const gone = (page, css, missing, ms) => until(page, missing, async () => !await page.locator(css).first().isVisible(), ms)
export const text = page => page.evaluate(() => document.body.innerText)
export const words = (page, re, missing, ms) => until(page, missing, async () => re.test(await text(page)), ms)
// One thing a person does. If it fails, this is the "did" in the report.
export async function step(page, did, fn) { page.at = did; return fn() }
export async function go(page, path) { await page.goto(HOME + path, { waitUntil: 'domcontentloaded' }); await settle(page) }
// The one drop-down the whole portal uses. option: words on it, or nothing for the first one. type: what to look for first.
export async function pick(page, button, option, type) {
  await button.click()
  const layer = page.locator('.fx-sel-layer:not(.is-leaving)')
  if (type) await layer.locator('input').fill(type)
  await layer.locator('[role="option"]:not([aria-disabled="true"])', option ? { hasText: option } : undefined).first().click()
  await layer.waitFor({ state: 'detached' })
}
let on = null   // the page the job is on right now
// Asks the database until it agrees: some saves finish a moment after the screen does.
export async function kept(what, ask, good, page = on) {
  for (const from = Date.now(); ; await sleep(400)) {
    const over = enough(page, from, 10e3), t = Date.now(), row = await ask(); if (row && good(row)) return row
    if (Date.now() - t > 3000) tooSlow()   // the robot's own question
    const bad = page && await trouble(page); if (bad) no(`"${bad.slice(0, 160)}"`, true)
    if (over) no(`the page said it was done, but the database doesn't have it: ${what}`, true)
  }
}

// Opens a page as someone, does the job on it, and reports what went wrong with a picture of that very page. It also reports a crash or a failed
// request on the way, even when the job got done. Gives back true when the job got done, so a second page can carry on from it.
//   person: from ctx.fresh / ctx.person / worker / boss, or null for signed out.   allow: only what this job saves, see allowed() in lib.mjs
export async function use(ctx, job, person, { wide, allow = [], path, who }, fn) {
  let page, done = false; const was = copyWas.slow, asked = () => (page?.problems || []).filter(p => p.kind === 'request' && ![...page.slow].some(n => p.saw.includes(`/${n} answered 500`)))
  try {
    page = await ctx.open(person, { wide, allow, path, theme: small(wide) ? 'dark' : 'light' }); page.setDefaultTimeout(12e3); on = page; if (who) page.who = who
    page.slow = new Set(); page.on('response', async r => { if (r.status() === 500 && (await r.json().catch(() => ({}))).code === '57014') page.slow.add(new URL(r.url()).pathname.split('/').pop()) })
    page.at = `opened ${path.split(/[?#]/)[0].replace(/[0-9a-f-]{36}/, 'one')}`
    await awake(page, async () => {
      if (!await settle(page) || await trouble(page)) {   // once more, like a person would. It's only let go when the copy was slow
        if (page.problems.some(p => p.kind === 'crash')) no('a page that ran into a problem')
        const bad = await trouble(page), saw = `${bad ? `"${bad.slice(0, 160)}"` : 'it never finished loading'}${asked().map(p => ` (${p.saw})`).join('')}`, slow = copyWas.slow > was
        page.problems.length = 0; await page.reload({ waitUntil: 'domcontentloaded' })
        if (!await settle(page)) no('the page never finished loading, twice', true)
        if (slow) ctx.log(`     SLOW: ${page.at}: ${saw}. It was fine the second time`)
        else await ctx.fail(page, { kind: 'job', did: page.at, saw: `${saw} (it was fine after a refresh)`, key: `job ${job} ${plain(page.at)} ${gist(saw)}` })
      }
      await fn(page)
    })
    done = true
  } catch (e) {
    if (e.slow) throw e   // the copy, not the portal: index.mjs tries the job once more
    const slow = !page || lagging(page); if (slow && copyWas.slow === was) tooSlow()   // what it still waits for won't come in any more: the window closes
    const froze = e.frozen || (page && await answers(page).then(() => false, () => true)), saw = froze ? FROZE : e.saw || await (page && trouble(page)) || tidy(e.message)
    // a crash on the page already says why the job ended here. A request that was refused (400 to 499) is a real no, however slow the copy is.
    if (!page?.problems.some(p => p.kind === 'crash')) await ctx.fail(page, { kind: 'job', did: page?.at || 'tried to open the portal', saw: `${saw}${asked().map(p => ` (${p.saw})`).join('')}`, late: slow && !froze && (!!e.late || e.name === 'TimeoutError') && !asked().some(p => /answered 4\d\d/.test(p.saw)), key: `job ${job} ${plain(page?.at || 'open')} ${gist(saw)}` })
    if (page?.blocked.some(b => !/fetch-secrets/.test(b))) ctx.log(`     refused on that page: ${[...new Set(page.blocked)].join(', ')}`)
    return false
  } finally {
    // a request the database gave up on after 8 seconds is slowness: said, not filed. One that failed along with the job is in its line already.
    for (const n of page?.slow || []) ctx.log(`     SLOW: ${n} took over 8 seconds and was given up`)
    const did = `did the "${job}" job (last: ${page?.at})`
    for (const p of (page?.problems || []).filter(p => p.kind === 'crash')) await ctx.fail(page, { kind: 'crash', did, saw: p.saw })
    if (done) for (const p of asked()) await ctx.fail(page, { kind: 'request', did, saw: `a failed request: ${p.saw}`, why: p.saw, late: /answered 5(0[2-4]|2\d|4[46])|failed \(/.test(p.saw), key: `request ${plain(p.saw)}` })
    on = null; await page?.leave()
  }
  return done
}
const tidy = m => { const s = scrub(m).split(/ ?Call log/)[0], l = /waiting for locator\('(.+?)'\)/.exec(scrub(m)); return (l ? `it never got to "${l[1]}"` : s).slice(0, 200) }

// ── the robots the jobs share ── made once a run. worker: an agent with leads, clients and working hours. boss: a Team Leader.
const crews = new WeakMap()
const crew = (ctx, kind, as) => {
  if (!crews.has(ctx.run)) crews.set(ctx.run, {})
  const c = ctx.crew || crews.get(ctx.run)
  return c[as] ??= ctx.fresh(kind, { as }).catch(e => { delete c[as]; throw e })
}
export const worker = ctx => crew(ctx, 'full', 'worker')
export const boss = ctx => crew(ctx, 'leader', 'boss')

// ── the call sheet ── several jobs start from one
// P1281: a sale asks "Do they have an old policy to cancel?" wherever it's on for them. best: also when to call them, unless it's already known.
export async function oldPolicy(page, form, yes) {
  const ask = form.locator('[data-old-ask]'); if (!await ask.count()) return false
  const q = ask.getByRole('radio', { name: yes ? 'Yes' : 'No', exact: true }); if (await q.count()) await q.click()
  if (yes) await ask.getByRole('radio', { name: 'Afternoon', exact: true }).click()
  return true
}
export const SHEET = { rpc: ['call_sheet_save', 'call_sheet_sold', 'call_sheet_not_sold'] }
const ten = p => p.slice(2)   // +15125550101 -> 5125550101, the way someone types it
// Opens New call and fills in the start of a sheet: name, phone, reason, birth date, state. fill: more, before it checks it was saved.
export async function sheet(ctx, page, who, { name, num, fill }) {
  const cs = page.locator('.cs'), box = k => cs.locator(`[data-f="${k}"]`)
  await step(page, 'opened a new call sheet', async () => { await page.locator('[data-new-call]:visible').first().click(); await cs.waitFor() })
  const row = await step(page, 'filled in a call sheet', async () => {
    for (const [k, v] of [['name', name], ['phone', ten(num)], ['why', 'Wants the funeral covered'], ['dob', '03/04/1961']]) {
      const el = box(k).locator('input, textarea').first(); await el.click(); await el.pressSequentially(v, { delay: 3 }); await el.blur()
    }
    await pick(page, box('state').locator('button').first(), 'Texas')
    await fill?.(cs, box)
    await shows(page, '.cs [data-save="saved"]', 'the call sheet never said Saved')
    return kept('the call sheet', () => read(ctx.db.from('call_sheets').select('id, info, phone').eq('agent_id', who.id).eq('info->>name', name).maybeSingle(), 'call sheet'), r => r.info.state === 'TX' && r.info.dob === '1961-03-04' && r.phone === num)
  })
  return { cs, id: row.id }
}
export const sheetNow = (ctx, id) => read(ctx.db.from('call_sheets').select('status, reason, next_at, lead_id, policy_id, win_id, sale').eq('id', id).single(), 'call sheet')
export const leadNow = (ctx, id) => read(ctx.db.from('leads').select('outcome, outcome_reason, inbound_stage, follow_up_at, sale_ap, sale_carrier, assigned_rep_id').eq('id', id).single(), 'lead')
