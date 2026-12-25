// P1248: the main jobs, start to finish. A robot does each one in the live portal like a person would, then the database is asked
// whether it really happened. Nothing here calls, texts, charges or posts. Emails go only to the run's own robot addresses.
import { HOME, addClient, addLead, db, plain, scrub, settle, sleep } from './lib.mjs'
import { readMail, waitForMail } from './inbox.mjs'
import { PATH } from '../../src/lib/path1234.js'

const PHONE = 390, COMPUTER = 1280
const TALKS = 5          // messages to Athena in one run; each is about a tenth of a cent
const CENTS = 20         // and the most she may spend on one robot
const read = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${scrub(error.message)}`); return data }
const no = saw => { throw Object.assign(new Error(saw), { saw }) }
const must = (ok, saw) => { if (!ok) no(saw) }
const first = who => who.name.split(' ')[1]
// One page of the portal asks the live database about 50 things, and it is small: a second page while it catches up makes the whole
// portal slow for real people. So every page waits for five quick answers in a row, and the jobs open one page at a time.
async function rest() {
  for (let good = 0, i = 0; good < 5; i++, await sleep(1200)) {
    if (i > 90) no('the live database stayed slow for minutes, so the robot stopped')
    const t = Date.now(), { error } = await db.from('agent_teams').select('id').limit(1)
    good = !error && Date.now() - t < 350 ? good + 1 : 0
  }
}
const inTurn = async list => { for (const f of list) await f() }
const near = (iso, day) => Math.abs(Date.parse(iso) - Date.now() - day * 864e5) < 1.5 * 864e5

// A robot never gets booking hours: the database then adds a lead setting that keeps its account from being deleted.
// The jobs share a few robots, made once a run: { worker: an agent with leads and clients, boss: a Team Leader }.
const crews = new WeakMap()
function crew(ctx, kind, as) {
  if (!crews.has(ctx.run)) crews.set(ctx.run, { talks: 0, broke: false })
  const c = crews.get(ctx.run)
  c[as] ??= (async () => {
    await rest()
    const who = await ctx.fresh(kind, { as })
    await read(db.from('athena_people').update({ cap_cents: CENTS }).eq('agent_id', who.id).select('agent_id'), 'Athena\'s limit')
    return who
  })().catch(e => { delete c[as]; throw e })
  return c[as]
}
const worker = ctx => crew(ctx, 'full', 'worker'), boss = ctx => crew(ctx, 'leader', 'boss')

// ── using a page ──
// What the portal itself says is wrong, if anything.
const trouble = page => page.evaluate(() => [...document.querySelectorAll('.ov-crash, .tp-note-toast.is-bad, .cs-bad, .sl-err, [data-save="error"], [data-part-failed], .dz-err')]
  .filter(e => e.getClientRects().length).map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)[0] || '').catch(() => '')
// Waits for something to be true. A message saying it went wrong ends the wait at once, in the portal's own words.
async function until(page, missing, test, ms = 25e3) {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    if (await test().catch(() => false)) return
    const bad = await trouble(page); if (bad) no(`"${bad.slice(0, 160)}"`)
    if (Date.now() > end) no(missing)
  }
}
const shows = (page, css, missing, ms) => until(page, missing, () => page.locator(css).first().isVisible(), ms)
const words = (page, re, missing, ms) => until(page, missing, async () => re.test(await page.evaluate(() => document.body.innerText)), ms)
// One thing a person does. If it fails, this is the "did" in the report.
async function step(page, did, fn) {
  page.at = did
  return fn()
}
// Opens a page, does the job on it, and reports what went wrong with a picture of that very page. Also reports a crash or a failed
// request that happened on the way, even when the job got done.
async function use(ctx, job, person, { wide, allow = [], path }, fn) {
  let page, done = false
  try {
    await rest()
    page = await ctx.open(person, { wide, allow, path }); page.setDefaultTimeout(15e3)
    page.slow = new Set(); page.on('response', async r => { if (r.status() === 500 && (await r.json().catch(() => ({}))).code === '57014') page.slow.add(new URL(r.url()).pathname.split('/').pop()) })
    page.at = `opened ${path.split(/[?#]/)[0].replace(/[0-9a-f-]{36}/, 'one')}`
    if (!await settle(page) || await trouble(page)) {   // once more, like a person would; said out loud, and a second time is a failure
      ctx.log(`     SLOW: ${page.at} and it didn't load the first time (${page.problems.map(p => p.saw).join(', ') || 'no answer'}). Tried once more`)
      if (page.problems.some(p => p.kind === 'crash')) no(page.problems.find(p => p.kind === 'crash').saw)
      await rest(); page.problems.length = 0; await page.reload({ waitUntil: 'domcontentloaded' })
      must(await settle(page), 'the page never finished loading, twice')
    }
    await fn(page); done = true
  } catch (e) {
    const saw = e.saw || await (page && trouble(page)) || tidy(e.message)
    await ctx.fail(page, { kind: 'job', did: page?.at || 'tried to open the portal', saw, key: `job ${job} ${plain(page?.at || 'open')}` })
    if (page?.blocked.length) ctx.log(`     refused on that page: ${[...new Set(page.blocked)].join(', ')}`)
    return false
  } finally {
    // a request the database gave up on after 8 seconds is slowness: said, not filed. A refusal that already failed the job isn't filed twice.
    for (const n of page?.slow || []) ctx.log(`     SLOW: ${n} took over 8 seconds and was given up`)
    for (const p of (page?.problems || []).filter(p => p.kind !== 'request' || (done && ![...page.slow].some(n => p.saw.includes(`/${n} answered 500`))))) await ctx.fail(page, { kind: p.kind, did: `did the "${job}" job (last: ${page.at})`, saw: p.saw })
    await page?.leave()
  }
  return done
}
const tidy = m => { const s = scrub(m).split(/ ?Call log/)[0], l = /waiting for locator\('(.+?)'\)/.exec(scrub(m)); return (l ? `it never got to "${l[1]}"` : s).slice(0, 200) }
// The one drop-down the whole portal uses.
async function pick(page, button, option, type) {
  await button.click()
  const layer = page.locator('.fx-sel-layer:not(.is-leaving)')
  if (type) await layer.locator('input').fill(type)
  await layer.locator('[role="option"]:not([aria-disabled="true"])', option ? { hasText: option } : undefined).first().click()
  await layer.waitFor({ state: 'detached' })
}
// Asks the database until it agrees: some saves finish a moment after the screen does.
async function kept(what, ask, good, page) {
  let row
  for (const end = Date.now() + 10e3; Date.now() < end; await sleep(500)) { row = await ask(); if (row && good(row)) return row; const bad = page && await trouble(page); if (bad) no(`"${bad.slice(0, 160)}"`) }
  no(`the page said it was done, but the database doesn't have it: ${what}`)
}

// ── the call sheet ──
async function sheet(ctx, page, who, { name, phone }) {
  const cs = page.locator('.cs'), box = k => cs.locator(`[data-f="${k}"]`)
  await step(page, 'opened a new call sheet', async () => { await page.locator('[data-new-call]:visible').first().click(); await cs.waitFor() })
  await step(page, 'filled in a call sheet', async () => {
    for (const [k, v] of [['name', name], ['phone', phone], ['why', 'Wants the funeral covered'], ['dob', '03/04/1961']]) {
      const el = box(k).locator('input, textarea').first(); await el.click(); await el.pressSequentially(v, { delay: 3 }); await el.blur()
    }
    await pick(page, box('state').locator('button').first(), 'Texas')
    await shows(page, '.cs [data-save="saved"]', 'the call sheet never said Saved')
  })
  const row = await step(page, 'filled in a call sheet', () => kept('the call sheet', () => read(db.from('call_sheets').select('id, info, phone').eq('agent_id', who.id).eq('info->>name', name).maybeSingle(), 'call sheet'), r => r.info.state === 'TX' && r.info.dob === '1961-03-04' && r.phone === `+1${phone}`))
  return { cs, id: row.id }
}
const sheetNow = id => read(db.from('call_sheets').select('status, reason, next_at, lead_id, policy_id, win_id, sale').eq('id', id).single(), 'call sheet')
const leadNow = id => read(db.from('leads').select('outcome, outcome_reason, inbound_stage, follow_up_at, sale_ap, sale_carrier, assigned_rep_id').eq('id', id).single(), 'lead')

async function sold(ctx) {
  const who = await worker(ctx)
  await use(ctx, 'sold', who, { wide: COMPUTER, allow: ['sheet'], path: '/agent/leads' }, async page => {
    const { cs, id } = await sheet(ctx, page, who, { name: 'Robot Sol Sheet', phone: '5125550198' })
    await step(page, 'marked a call sheet Sold', async () => {
      await cs.locator('[data-sheet-sold]').click()
      await cs.locator('[data-sold-ap]').fill('1176')
      await pick(page, cs.locator('.tp-field', { hasText: 'Carrier' }).first().locator('button').first(), 'Transamerica', 'Transamerica')
      await cs.locator('[data-sold-number]').fill('RB-44821')
      await cs.locator('[data-sold-draft]').fill(new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10))
      await cs.getByText('Approved', { exact: true }).click()
      await cs.locator('[data-sold-save]').click()
      await shows(page, '.cs [data-sold-done="approved"]', 'it never said it was sold')
      const s = await kept('the sheet marked Sold', () => sheetNow(id), r => r.status === 'sold')
      ctx.track('leads', s.lead_id); ctx.track('policies', s.policy_id)
      must(!s.win_id, 'the sale was put in line for a team\'s Discord, and a robot\'s never should be')
      must(s.lead_id, 'the sheet is Sold but made no lead'); must(s.policy_id, 'the sheet is Sold but made no client')
      const l = await leadNow(s.lead_id), p = await read(db.from('policies').select('agent_id, source, carrier_name, policy_number, client_first_name').eq('id', s.policy_id).single(), 'client')
      must(l.outcome === 'sold' && Number(l.sale_ap) === 1176 && l.assigned_rep_id === who.id, 'the lead isn\'t marked Sold with its $1,176')
      must(p.agent_id === who.id && p.source === 'call_sheet' && p.carrier_name === 'Transamerica' && p.policy_number === 'RB-44821', 'the new client doesn\'t have the carrier and policy number typed')
    })
    await step(page, 'looked for the new client after a sale', async () => { await rest(); await page.goto(`${HOME}/agent/clients`); await settle(page); await words(page, /Robot Sheet|Robot Sol/, 'the new client isn\'t on the Clients page') })
  })
}

async function notsold(ctx) {
  const who = await worker(ctx)
  await use(ctx, 'notsold', who, { wide: PHONE, allow: ['sheet'], path: '/agent/leads' }, async page => {
    const { cs, id } = await sheet(ctx, page, who, { name: 'Robot Nia Notsold', phone: '5125550197' })
    await step(page, 'marked a call sheet Not sold with a call back in 3 days', async () => {
      await cs.locator('[data-sheet-not-sold]').click()
      await cs.locator('[data-reason="think"]').click(); await cs.locator('[data-when="3"]').click(); await cs.locator('[data-not-sold-save]').click()
      await shows(page, '.cs [data-not-sold]', 'it never said it was saved')
      const s = await kept('the sheet marked Not sold', () => sheetNow(id), r => r.status === 'not_sold')
      ctx.track('leads', s.lead_id)
      must(s.lead_id && s.next_at && near(s.next_at, 3), 'the call back isn\'t in 3 days')
      const l = await leadNow(s.lead_id)
      must(l.outcome === 'follow_up' && l.follow_up_at === s.next_at && l.assigned_rep_id === who.id, 'the lead isn\'t a follow up for that day')
    })
  })
}

// ── book a call ──
const bookButton = page => page.size === 'phone' ? page.getByRole('button', { name: 'Book a call' }).last() : page.locator('button[aria-label="Book a call"]')
const bookPath = wide => wide === PHONE ? '/agent/calendar' : '/agent'
// A new agent with nobody to call: the pop-up has to open and say so. (Dec 24: it crashed the page.)
async function bookempty(ctx) {
  const who = await ctx.person('empty')
  await inTurn([COMPUTER, PHONE].map(wide => () => use(ctx, 'bookempty', who, { wide, path: bookPath(wide) }, page => step(page, 'tapped Book a call with no leads or clients', async () => {
    await bookButton(page).click()
    await words(page, /Nobody to book yet/, 'it never said "Nobody to book yet"')
    must(await page.getByRole('button', { name: 'Book it', exact: true }).isDisabled(), 'Book it could be tapped with nobody picked')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await until(page, 'Cancel didn\'t close it', async () => !await page.getByText('Nobody to book yet').count())
    must(!await trouble(page), await trouble(page))
  }))))
}
async function book(ctx) {
  const who = await worker(ctx), lead = who.leads[4]   // Ed, a follow up
  await use(ctx, 'book', who, { wide: PHONE, allow: ['book'], path: bookPath(PHONE) }, page => step(page, 'booked a call with a follow-up lead', async () => {
    await bookButton(page).click()
    await pick(page, page.locator('button[aria-label^="Who:"]'), 'Ed Followup')
    const time = page.locator('button[aria-label^="Time (the client"]'), days = page.getByRole('radiogroup', { name: 'Day', exact: true }).getByRole('radio'), n = await days.count()
    let open = false
    for (let i = 0; i < n && !open; i++) { await days.nth(i).click(); await sleep(150); open = await time.isEnabled() }
    must(open, 'no day had an open time')
    await pick(page, time)
    await page.getByRole('button', { name: 'Book it', exact: true }).click()
    await until(page, 'the pop-up stayed open and said nothing', async () => !await page.getByRole('button', { name: 'Book it', exact: true }).count())
    await kept('the booked call', () => leadNow(lead), l => l.inbound_stage === 'booked' && !l.outcome)
    const ev = await read(db.from('inbound_events').select('detail').eq('lead_id', lead).eq('kind', 'booked').order('at', { ascending: false }).limit(1), 'booking')
    must(Date.parse(ev[0]?.detail?.at) > Date.now(), 'the booking has no time ahead of now')
  }))
}

// ── mark a result ──
// These agents have Servicing, so Sold here only leads on to Submit a policy, which the robot never sends. Sold is in the call sheet job.
async function result(ctx) {
  const who = await worker(ctx), extra = await addLead(ctx.run, who, { name: 'Max Met', stage: 'met', at: new Date(Date.now() - 864e5).toISOString() })
  const card = (page, k) => page.locator(`[data-sheet="result"] button[data-result="${k}"]`)
  const save = async page => { await rest(); await page.locator('[data-result-save]').click(); await until(page, 'the pop-up stayed open and said nothing', async () => !await page.locator('[data-result-save]').count()) }
  await inTurn([
    () => use(ctx, 'result', who, { wide: PHONE, allow: ['result'], path: `/agent/inbounds/${who.leads[3]}` }, page => step(page, 'marked a lead Follow up', async () => {
      await page.getByRole('button', { name: /How did it go/ }).first().click()
      await card(page, 'follow_up').click()
      // no time found for them? Pick the first day, as the pop-up says to. Still greyed out: a person is stuck here too.
      const go = page.locator('[data-result-save]'), why = () => page.locator('[data-follow-slot]').innerText()
      await go.waitFor(); if (await go.isDisabled()) { await page.getByRole('radiogroup', { name: 'Follow up day' }).getByRole('radio').nth(1).click(); await sleep(300) }
      must(await go.isEnabled(), `"${await why()}" It says the same with a day picked, and Save stays greyed out`)
      await save(page)
      await kept('the lead as a follow up', () => leadNow(who.leads[3]), l => l.outcome === 'follow_up' && Date.parse(l.follow_up_at) > Date.now(), page)
    })),
    () => use(ctx, 'result', who, { wide: COMPUTER, allow: ['result'], path: `/agent/inbounds/${extra}?outcome=1` }, page => step(page, 'marked a lead Not interested, too expensive', async () => {
      await card(page, 'not_interested').click()
      await page.getByRole('radio', { name: 'Too expensive' }).click(); await save(page)
      await kept('the lead as not interested', () => leadNow(extra), l => l.outcome === 'not_interested' && /too expensive/i.test(l.outcome_reason || ''), page)
    })),
  ])
}

// ── Athena ──
// Says one thing to her on the page and gives back her answer from the database. Two broken answers in a row ring a real person's
// phone, so after one the run asks her nothing more.
async function say(ctx, page, who, text) {
  const c = crews.get(ctx.run)
  if (c.broke) no('she already gave a broken answer in this run, so the robot stopped asking')
  if (++c.talks > TALKS) no(`it took more than ${TALKS} messages, so the robot stopped`)
  const hers = () => read(db.from('athena_messages').select('id, role, text, cards, at').eq('agent_id', who.id).eq('role', 'athena').order('at', { ascending: false }).limit(20), 'Athena\'s answers')
  const before = new Set((await hers()).map(m => m.id)), chat = page.locator('[data-athena35="chat"]')
  if (!await chat.count()) { await page.locator('[data-owl]:visible').first().click(); await chat.waitFor() }
  await chat.locator('textarea[aria-label="Message Athena"]').fill(text)
  await chat.locator('button[aria-label="Send"]').click()
  let m
  await until(page, 'she never answered', async () => { m = (await hers()).find(x => !before.has(x.id)); return !!m }, 70e3)
  if (/broken on my end/i.test(m.text)) { c.broke = true; no(`"${m.text.slice(0, 120)}"`) }
  await until(page, 'her answer never showed on the page', async () => !await chat.locator('[aria-label="Athena is working on it"]').count() && (!m.text || (await chat.innerText()).replace(/\s+/g, ' ').includes(m.text.replace(/\s+/g, ' ').trim().slice(0, 40))))
  return m
}
async function athena(ctx) {
  const agent = await worker(ctx), lead = await boss(ctx)
  // facts only this robot has, and not in the question
  await addClient(ctx.run, lead, { first: 'Kit', ap: 1560 })
  await inTurn([
    () => use(ctx, 'athena', agent, { wide: PHONE, allow: ['athena'], path: '/agent' }, page => step(page, 'asked Athena what a client pays', async () => {
      const m = await say(ctx, page, agent, `How much does my client Robot Hal pay a month?`)
      must(/\b110\b|1,?320/.test(m.text), `an answer without the right number ($110): "${m.text.slice(0, 160)}"`)
    })),
    () => use(ctx, 'athena', lead, { wide: COMPUTER, allow: ['athena'], path: '/agent' }, page => step(page, 'asked Athena what a client pays', async () => {
      const m = await say(ctx, page, lead, `How much does my client Robot Kit pay a month?`)
      must(/\b130\b|1,?560/.test(m.text), `an answer without the right number ($130): "${m.text.slice(0, 160)}"`)
    })),
  ])
  const used = await read(db.from('athena_usage').select('micros').in('agent_id', [agent.id, lead.id]), 'Athena\'s cost')
  ctx.log(`     Athena cost ${(used.reduce((n, u) => n + u.micros, 0) / 1e4).toFixed(2)} cents`)
}
// The idea is taken off the list the moment it has been read back, so nobody ever plans it.
async function dropIdeas(who) {
  const mine = (await read(db.from('idea_people').select('idea_id').eq('agent_id', who.id), 'ideas')).map(i => i.idea_id)
  for (const id of mine) {
    const all = await read(db.from('idea_people').select('agent_id').eq('idea_id', id), 'who wants it')
    if (all.every(a => a.agent_id === who.id)) await read(db.from('ideas').delete().eq('id', id), 'take the idea off')
  }
  return mine.length ? (await read(db.from('ideas').select('id').in('id', mine), 'ideas')).length : 0
}
async function idea(ctx) {
  const who = await boss(ctx)
  try {
    await use(ctx, 'idea', who, { wide: PHONE, allow: ['idea'], path: '/agent' }, async page => {
      await step(page, 'told Athena an idea', async () => {
        let m = await say(ctx, page, who, 'I have an idea for Ohvara: let me pin one recruit to the top of my Agents list. Today I scroll to find them. It is only for me. Just add it.')
        const card = () => m.cards?.find(c => c.type === 'show')
        for (let i = 0; i < 2 && !card(); i++) m = await say(ctx, page, who, 'It is only for me, on my own Agents list. Nothing else to it. Just add it.')
        must(card(), `no card to say yes to: "${m.text.slice(0, 160)}"`)
        await shows(page, '[data-card="show"][data-status="waiting"] [data-yes]', 'the card never showed')
      })
      await step(page, 'tapped That\'s it on the idea', async () => {
        await rest()   // the tap reads the whole Agents list again, which gives up after 8 seconds when the database is busy
        await page.locator('[data-card="show"][data-status="waiting"] [data-yes]').last().click()
        await words(page, /on the list/i, 'she never said it\'s on the list')
        await kept('the idea', async () => { const p = await read(db.from('idea_people').select('idea_id, ideas(status, title)').eq('agent_id', who.id), 'idea'); return p.length === 1 && p[0].ideas }, i => i.status === 'new' && /pin|recruit|top/i.test(i.title))
        await page.locator('button[aria-label="Your team’s ideas"]').click()
        await shows(page, '[data-athena35="ideas"] [data-idea]', 'the idea isn\'t under "Your team\'s ideas"')
      })
    })
  } finally { if (await dropIdeas(who)) no('the robot\'s idea could not be taken off the list') }
}

// ── recruits ──
const personAt = id => `/agent/team?tab=agents&person=${id}`
// Everything up to where they are, marked done the way a leader's tap does it.
const doneUpTo = (items, by) => Object.fromEntries(items.flatMap(i => [i.key, i.tk]).filter(Boolean).map(k => [k, { at: new Date().toISOString(), by: by.name }]))
const setPerson = (who, x) => read(db.from('team_people').update(x).eq('id', who.person).like('name', 'Robot %').select('id').single(), 'recruit')
const recruitAccount = who => read(db.from('team_path').select('user_id, email, opened_at, sent_at').eq('person_id', who.person).maybeSingle(), 'their portal')

async function send(ctx) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: 'invited', account: false })
  await setPerson(who, { handler: lead.id })
  // Can the robot read its mail? Then the real email is sent and its link used. If not, that is said, and the copied link stands in.
  const inbox = await readMail(who.email).then(() => '', e => scrub(e.message))
  if (inbox) ctx.log(`     NOT SET UP: the recruit's email was not checked (${inbox})`)
  let link = '', since = Date.now() - 5000
  const sent = await use(ctx, 'send', lead, { wide: COMPUTER, allow: ['sendPortal'], path: personAt(who.person) }, page => step(page, inbox ? 'copied a recruit\'s portal link' : 'sent a recruit their portal', async () => {
    await page.locator(inbox ? '[data-portal="new"] [data-copy]' : '[data-portal="new"] [data-send]').click()
    await page.locator('[data-portal-email]').fill(who.email)
    const [r] = await Promise.all([page.waitForResponse(x => /\/functions\/v1\/recruit-path$/.test(x.url()) && x.request().method() === 'POST', { timeout: 40e3 }), page.locator('[data-portal-go]').click()])
    const b = await r.json().catch(() => ({}))
    must(r.ok() && b.ok, `"${b.error || `the server answered ${r.status()}`}"`)
    if (inbox) link = b.link; else must(b.sent, 'the email didn\'t go out')
    await shows(page, '[data-portal="on"]', 'the page never showed that they have a portal now')
    await kept('their portal', () => recruitAccount(who), p => p.user_id && p.email === who.email)
  }))
  if (!sent) return
  if (!inbox) {
    try { link = (await waitForMail(who.email, { since })).links.find(l => /\/path#[0-9a-f]{64}$/.test(l)) } catch (e) { return void await ctx.fail(null, { kind: 'job', did: 'sent a recruit their portal and waited for the email', saw: scrub(e.message), key: 'job send email' }) }
  }
  const code = /#([0-9a-f]{64})$/.exec(link || '')?.[1]
  if (!code) return void await ctx.fail(null, { kind: 'job', did: inbox ? 'copied a recruit\'s portal link' : 'opened a recruit\'s email', saw: 'no link to a portal in it', key: 'job send link' })
  await use(ctx, 'send', null, { wide: PHONE, allow: ['enter', 'checkin'], path: `/path#${code}` }, page => step(page, 'opened their portal link as a recruit and tapped Let\'s start', async () => {
    page.who = 'recruit'
    await shows(page, '[data-gate="hello"]', 'the welcome page never showed')
    must((await page.locator('[data-gate="hello"]').innerText()).includes('Welcome, Robot'), 'the welcome doesn\'t use their name')
    await page.locator('[data-lets-start]').click()
    await shows(page, '[data-recruit="today"]', 'their portal never opened')
    await kept('that they got in', () => recruitAccount(who), p => !!p.opened_at)
    const a = await read(db.from('profiles').select('role, is_test, is_demo').eq('email', who.email).single(), 'recruit account')
    must(a.role === 'recruit' && a.is_test && a.is_demo, 'the account isn\'t a recruit\'s test account')
    const l = await read(db.from('recruit_links').select('used_at').eq('person_id', who.person), 'link')
    must(l.some(x => x.used_at), 'the link still counts as unused')
  }))
}

async function checkin(ctx) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: 'studying' })
  await setPerson(who, { handler: lead.id, done: doneUpTo(PATH.filter(i => i.stage === 'start'), lead), dates: { course_start: new Date().toISOString().slice(0, 10) } })
  await use(ctx, 'checkin', who, { wide: PHONE, allow: ['checkin'], path: '/recruit' }, page => step(page, 'checked in as a recruit with Finished it', async () => {
    const hello = page.locator('[data-lets-start]'); if (await hello.count()) { await hello.click(); await settle(page) }
    await shows(page, '[data-recruit="today"] [data-checkin]', 'Today has no check-in on it')
    await page.locator('[data-say="finished"]').first().click()
    const rows = () => read(db.from('recruit_checkins').select('said').eq('person_id', who.person), 'check-in')
    await kept('the check-in', rows, r => r.length === 1 && r[0].said === 'finished')
    const w = await read(db.from('team_path').select('course').eq('person_id', who.person).single(), 'course')
    must(w.course?.list?.some(c => c.n === 1 && c.end), 'chapter 1 isn\'t marked finished')
    await page.reload(); await settle(page)
    await words(page, /Chapter 2|Chapter 1 done/, 'after a reload Today doesn\'t show the check-in')
  }))
}

async function makeagent(ctx) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: 'ready' }), now = new Date().toISOString()
  await setPerson(who, { handler: lead.id, step: 'contracting', npn: '20010046', states: ['OK', 'TX'], training: ['a', 'b', 'c', 'd', 'e', 'f'], done: doneUpTo(PATH, lead), dates: { exam_result: 'passed', course_start: new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10) } })
  await read(db.from('team_path').update({ course: { at: now, final: 'passed', list: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, end: now.slice(0, 10) })) } }).eq('person_id', who.person).select('person_id'), 'course')
  const made = await use(ctx, 'makeagent', lead, { wide: COMPUTER, allow: ['makeAgent'], path: personAt(who.person) }, async page => {
    await step(page, 'opened Make an agent for a recruit who did every step', async () => {
      await shows(page, '[data-make]', 'there is no Make an agent button'); await page.locator('[data-make]').click()
      await shows(page, '[data-make-in]:not([data-make-in="wait"])', 'it never said what it costs')
      const step_ = await page.locator('[data-make-in]').getAttribute('data-make-in')
      must(step_ !== 'price', 'it asks to pay for a Dialer. The robot stopped there and bought nothing')
      must(step_ === 'free' && /\$0\b/.test(await page.locator('[data-make-cost]').innerText()), `"${(await page.locator('[data-make-in]').innerText()).slice(-160)}"`)
    })
    await step(page, 'tapped Make an agent', async () => {
      await page.locator('[data-make-yes]').click()
      await shows(page, '[data-portal="agent"]', 'the page never said they are an agent now', 40e3)
      await kept('the recruit as an agent', () => read(db.from('profiles').select('role, npn, is_test, billing_exempt').eq('id', who.id).single(), 'new agent'), p => p.role === 'agent' && p.npn === '20010046' && p.is_test && p.billing_exempt)
      must((await read(db.from('team_people').select('agent_id').eq('id', who.person).single(), 'recruit')).agent_id === who.id, 'the Tracker row isn\'t tied to the new agent')
      must((await read(db.from('agent_team_members').select('role').eq('agent_id', who.id), 'team')).length === 1, 'the new agent isn\'t on the team')
      for (const t of ['lead_spend_charges', 'dialer_subscriptions']) must(!(await read(db.from(t).select('agent_id').eq('agent_id', who.id), t)).length, `a row in ${t}: something was charged`)
    })
  })
  if (!made) return
  // The person's side, with the sign-in they already had. No password is picked: the robot never types one.
  await use(ctx, 'makeagent', who, { wide: PHONE, allow: ['enter'], path: '/recruit' }, async page => {
    await step(page, 'opened their portal after being made an agent', async () => {
      await shows(page, '[data-gate="youin"]', 'the "You\'re in" page never showed')
      await page.locator('[data-youin-steps]').click(); await shows(page, '[data-gate="back"]', 'their seven steps never opened')
    })
    await step(page, 'went to the agent portal as a new agent', async () => { await rest(); await page.goto(`${HOME}/agent`); await settle(page); await shows(page, '.ma-tabbar', 'the agent portal never opened') })
  })
}

// In this order: the ones that need nobody else first. book uses the follow up that notsold and result leave alone.
export const jobs = { send, checkin, makeagent, sold, notsold, bookempty, book, result, athena, idea }
