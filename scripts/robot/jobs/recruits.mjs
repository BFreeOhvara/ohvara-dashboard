// P1248: recruits: their portal, their check-ins, what their leader sees, and becoming an agent. The robot does these instead of Brayden.
import { CHAPTERS, PATH, RECORDINGS } from '../../../src/lib/path1234.js'
import { dayDate } from '../../../src/lib/tracker1223.js'
import { sweep } from '../../../supabase/functions/recruit-path/core.js'
import { tick } from '../../../supabase/functions/team-ai/core.js'
import { formsBot } from '../formsbot.mjs'
import { readMail, waitForMail } from '../inbox.mjs'
import { Size, boss, dayOf, go, gone, inDays, kept, must, no, phone, pick, read, scrub, settle, shows, small, step, text, until, use, words } from './kit.mjs'

const LIST = '/agent/team?tab=agents', now = () => new Date().toISOString(), ago = d => new Date(Date.now() - d * 864e5).toISOString()
const SEND = { fn: ['recruit-path:send'] }, ENTER = { fn: ['recruit-path:look', 'recruit-path:enter'], auth: ['verify'], rpc: ['recruit_save'] }
const as = (what, wide) => what + Size(wide).toLowerCase()   // both sizes are one run, so each makes a person of its own
const first = who => who.name.split(' ')[1]
// Steps marked done the way a leader's tap does it.
const doneOf = (items, by) => Object.fromEntries(items.flatMap(i => [i.key, i.tk]).filter(Boolean).map(k => [k, { at: now(), by: by.name }]))
const starting = by => doneOf(PATH.filter(i => i.stage === 'start'), by)
const setPerson = (ctx, who, x) => read(ctx.db.from('team_people').update({ confirmed_at: ago(1), confirmed_by: 'Robot', ...x }).eq('id', who.person).like('name', 'Robot %').select('id').single(), 'recruit')
const setPortal = (ctx, who, x) => read(ctx.db.from('team_path').update(x).eq('person_id', who.person).like('email', 'robot.%').select('person_id').single(), 'their portal')
const personNow = (ctx, who) => read(ctx.db.from('team_people').select('step, dates, done, blocker, agent_id').eq('id', who.person).single(), 'recruit')
const portalNow = (ctx, who) => read(ctx.db.from('team_path').select('user_id, email, opened_at, course, info, done, agreed_at').eq('person_id', who.person).maybeSingle(), 'their portal')

// ── the leader's side ── Team, then Agents, then the person
const rowOf = who => `[data-person="${who.person}"]`
async function find(page, who) {
  await page.locator('input[aria-label="Find anyone on the team"]').fill(who.name)
  await shows(page, rowOf(who), 'they aren\'t on the Agents list')
}
async function openPerson(page, who) {
  await find(page, who); await page.locator(rowOf(who)).click()
  await shows(page, `[data-tracker-person="${who.person}"]`, 'their page never opened')
}
// Sends a recruit their portal the way a leader does, and gives back the email that came.
async function sendPortal(ctx, page, who) {
  const since = ago(1)
  await step(page, 'sent a recruit their portal', async () => {
    await openPerson(page, who)
    await shows(page, '[data-own-email]', 'there is no button to send their portal'); await page.locator('[data-own-email]').click()
    const box = page.locator('[data-own-person] input[type="email"]'); must(await box.inputValue() === who.email, 'the email we have for them isn\'t filled in')
    await page.locator('[data-own-send]').click()
    await words(page, /Sent\. \S+ can update things from there/, 'it never said it was sent', 40e3)
    await shows(page, '[data-portal="on"]', 'the page never showed that they have a portal now')
    await kept('their portal', () => portalNow(ctx, who), p => p.user_id && p.email === who.email)
  })
  return step(page, 'waited for the email with a recruit\'s portal', () => waitForMail(who.email, { since }))
}
// The private part of the link in an email. pick: the answer's own link. Never printed.
const linkIn = (mail, pick = '') => { for (const l of mail.links) { const m = /\/path#([0-9a-f]{64}(?:\.[a-z_]+)?)$/.exec(l)?.[1]; if (m && (m.split('.')[1] || '') === pick) return m } no('the email has no link to their portal in it') }

// ── the recruit's side ──
const today = '[data-recruit="today"]'
// Opens the link from an email on a browser nobody is signed in on, and does the rest there. gate: the page it opens to.
const byLink = (ctx, job, code, { wide, allow = [] }, fn) => use(ctx, job, null, { wide, allow: [ENTER, ...allow], path: `/path#${code}`, who: 'recruit' }, fn)
async function getIn(page, gate, button) {
  await shows(page, `[data-gate="${gate}"]`, 'the welcome page never showed')
  must(!await page.locator('input[type="password"]').count(), 'it asks for a password')
  await page.locator(button).click()
  await shows(page, today, 'their portal never opened')
}
const TABS = ['today', 'steps', 'info', 'team']
async function tab(page, k) {
  await (page.size === 'phone' ? page.locator('.r46-tabs button').nth(TABS.indexOf(k)) : page.locator(`nav a[href="/recruit/${k}"]`)).click()
  await shows(page, `[data-recruit="${k}"]`, 'the tab never opened')
}
async function group(page, key, label) {   // one part of My info: a row that opens on a phone, a list on the side on a computer
  if (page.size === 'phone') await page.locator(`[data-row="${key}"]:visible`).click(); else await page.locator('.r46-menu button', { hasText: label }).click()
  await shows(page, `[data-group="${key}"]`, `"${label}" never opened`)
}

const send = { area: 'recruits', does: 'as a leader, sends a recruit their portal, emails it again, and both links let the recruit in', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('invited', wide), account: false }); let mail, again
  await setPerson(ctx, who, { handler: lead.id, email: who.email })
  const sent = await use(ctx, 'send', lead, { wide, allow: [SEND], path: LIST }, async page => {
    mail = await sendPortal(ctx, page, who)
    must(/portal is ready/i.test(mail.subject), `the email is called "${mail.subject}"`)
    await step(page, 'emailed a recruit their portal again', async () => {
      await page.locator('[data-again]').click()
      must(await page.locator('[data-portal-email]').inputValue() === who.email, 'their email isn\'t filled in')
      await page.locator('[data-portal-go]').click()
      await words(page, /Sent\. If they don’t see it/, 'it never said it was sent', 40e3)
      again = await waitForMail(who.email, { since: Date.parse(mail.at) + 1 })
    })
  })
  if (!sent) return
  await byLink(ctx, 'send', linkIn(mail), { wide }, page => step(page, 'opened their portal from the email and tapped Let\'s start', async () => {
    await shows(page, '[data-gate="hello"]', 'the welcome page never showed')
    must((await page.locator('[data-gate="hello"]').innerText()).includes('Welcome, Robot'), 'the welcome doesn\'t use their name')
    await getIn(page, 'hello', '[data-lets-start]')
    await kept('that they got in', () => portalNow(ctx, who), p => !!p.opened_at)
    const a = await read(ctx.db.from('profiles').select('role, is_test, is_demo').eq('email', who.email).single(), 'recruit account')
    must(a.role === 'recruit' && a.is_test && a.is_demo, 'the account isn\'t a recruit\'s test account')
    must((await read(ctx.db.from('recruit_links').select('used_at').eq('person_id', who.person), 'link')).some(l => l.used_at), 'the link still counts as unused')
  }))
  await byLink(ctx, 'send', linkIn(again), { wide }, page => step(page, 'opened the second email\'s link on another device', () => getIn(page, 'back', '[data-open-mine]')))
} }

const marcus = { area: 'recruits', does: 'gets in from the email, checks in, fills in My info and asks for help, then the leader sees all of it', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('marcus', wide), account: false }), num = phone(); let mail
  await setPerson(ctx, who, { handler: lead.id, email: who.email, done: starting(lead), dates: { course_start: dayOf(new Date()) } })
  if (!await use(ctx, 'marcus', lead, { wide, allow: [SEND], path: LIST }, async page => { mail = await sendPortal(ctx, page, who) })) return
  const did = await byLink(ctx, 'marcus', linkIn(mail), { wide }, async page => {
    await step(page, 'opened their portal from the email', () => getIn(page, 'hello', '[data-lets-start]'))
    await step(page, 'checked in as a recruit with Finished it', async () => {
      await shows(page, `${today} [data-checkin]`, 'Today has no check-in on it')
      await page.locator('[data-say="finished"]').first().click()
      await kept('the check-in', () => read(ctx.db.from('recruit_checkins').select('said').eq('person_id', who.person), 'check-in'), r => r.length === 1 && r[0].said === 'finished')
      await kept('chapter 1 as finished', () => portalNow(ctx, who), p => p.course?.list?.some(c => c.n === 1 && c.end))
      await page.reload(); await settle(page)
      await words(page, /Chapter 1 done/, 'after a reload Today doesn\'t say chapter 1 is done')
    })
    await step(page, 'filled in where they live and how to reach them', async () => {
      const save = async (k, v) => { const el = page.locator(`[data-f="${k}"]`); await el.fill(v); await el.blur() }
      await tab(page, 'info'); await group(page, 'live', 'Where you live')
      await save('city', 'Tulsa'); await pick(page, page.locator('[data-group="live"] .tp-field', { hasText: 'State' }).locator('button').first(), 'Oklahoma', 'Oklahoma')
      await kept('where they live', () => portalNow(ctx, who), p => p.info?.city === 'Tulsa' && p.info.state === 'Oklahoma')
      const on = () => page.locator('[data-group="live"] .r46-next').click(); await on(); await shows(page, '[data-group="live"] .r46-err', 'Next went on with an empty street')   // P1300: a later step needs it
      await save('street', '1 Elm St'); await save('zip', '74103'); await on(); await shows(page, '[data-group="reach"]', 'Next never opened "How to reach you"')
      await save('phone', num.slice(2)); await save('email', who.email)
      await kept('how to reach them', () => portalNow(ctx, who), p => p.info.phone?.replace(/\D/g, '').endsWith(num.slice(2)) && p.info.email === who.email)
    })
    await step(page, 'said yes to sharing their info', async () => {
      await go(page, '/recruit/info/share'); await page.locator('[data-agree]:visible').click()
      await words(page, /You said yes/, 'it never said they said yes'); await kept('their yes', () => portalNow(ctx, who), p => !!p.agreed_at)
    })
    await step(page, 'tapped I need help', async () => {
      await go(page, '/recruit'); await page.locator('[data-help]:visible').first().click()
      await page.getByRole('radio', { name: 'I can’t get into the course' }).click(); await page.locator('[data-help-send]').click()
      await words(page, /Robot has it/, 'it never said who has it'); await page.locator('[data-help-done]').click(); await shows(page, '[data-stuck]', 'it doesn\'t stay on top of their page')   // P1300
      await kept('that they need help', () => personNow(ctx, who), p => /I can’t get into the course/.test(p.blocker?.note))
    })
  })
  if (did) await use(ctx, 'marcus', lead, { wide, path: LIST }, async page => {
    const it = page.locator('[data-tracker-person]'), says = (re, missing) => until(page, missing, async () => re.test(await it.innerText()), 12e3)
    await step(page, 'looked at a recruit\'s page after they checked in', async () => { await openPerson(page, who); await says(/Chapter 2 of 12\s*Robot says, today/, 'it doesn\'t show today\'s check-in') })
    await step(page, 'looked for a recruit who asked for help', () => says(/I can’t get into the course/, 'nothing says they need help'))
    await step(page, 'looked for the info a recruit filled in', async () => {
      await page.locator('[data-copy-info]').click()
      await says(/Oklahoma/, 'the state they typed isn\'t there'); must((await it.innerText()).includes(who.email), 'the email they typed isn\'t there')
    })
  })
} }

// ── "Did you book your test?" ── timers ask and mail everybody on the team, and they're off on the copy. This runs the portal's own two runs
// (the ten-minute one that asks, and the one that emails) for one robot: whatever they read about anybody else is left out before they see it,
// so nobody else is asked or mailed.
async function askByMail(ctx, who) {
  const call = (fn, args) => read(ctx.db.rpc(fn, args), fn), mine = o => Object.fromEntries(Object.entries(o || {}).filter(([id]) => id === who.person)), wrong = []
  const admin = async (fn, args = {}) => {
    if (fn === 'team_ai_tick_data') {
      const people = (await call('team_people_json', { p_team: ctx.team })).filter(p => p.id === who.person)
      return [{ team_id: ctx.team, cfg: { tracker_notes: true }, notes: true, rules: {}, leaders: [], people, asks: [], news: [], todos: [], weeks: {} }]
    }
    if (fn === 'my_path_mail_list') return (await call(fn, args)).filter(p => p.person_id === who.person)
    const got = await call(fn, args)
    return fn === 'team_own_data' ? { ...got, people: mine(got.people), told_on: mine(got.told_on), done: mine(got.done), asks: got.asks.filter(a => a.person_id === who.person) } : got
  }
  const log = (...a) => wrong.push(scrub(a.join(' ')))
  await tick({ admin, log })
  // the copy never sends an email: it's written down where the functions there write theirs
  await sweep({ admin, log, site: 'https://portal.ohvara.com', fn: 'https://portal.ohvara.com', send: async m => {
    await read(ctx.db.schema('copy').from('caught').insert({ kind: 'email', sent_by: 'recruit-path', to_whom: m.to, said: `${m.subject}\n${m.text}`, method: 'POST', url: 'https://api.resend.com/emails', body: { from: m.from, to: [m.to], subject: m.subject, html: m.html, text: m.text } }), 'the caught list'); return true
  } })
  if (wrong.length) throw new Error(`Asking the robot's own person failed: ${wrong[0]}`)
}
// They're asked between 9 AM and 8 PM on their own clock, so the robot lives where it's 2 PM.
const at2 = () => { const h = 14 - new Date().getUTCHours(); return h ? `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}` : 'Etc/GMT' }

const emailtap = { area: 'recruits', does: 'answers "Did you book your test?" from the email, takes it back, answers again, then the leader looks', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('tapper', wide) }), alone = await ctx.fresh('recruit', { as: as('alone', wide), account: false })
  const day = dayOf(inDays(10)), said = `Booked, ${new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' })} ${new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
  await setPerson(ctx, who, { handler: lead.id, done: starting(lead), dates: { course_start: dayOf(inDays(-8)) } }); await setPerson(ctx, alone, { handler: lead.id })
  await setPortal(ctx, who, { reminders: true, sent_at: ago(8), opened_at: ago(8), hello_at: ago(8), tz: at2(), tz_known: true })
  await read(ctx.db.from('recruit_checkins').insert({ person_id: who.person, on_day: dayOf(inDays(-1)), said: 'finished', at: ago(1) }), 'check-in')   // somebody who went quiet isn't asked
  await askByMail(ctx, who)
  const mail = (await readMail(who.email))[0]; must(mail, 'no email asked them about their test'); must(mail.subject === 'Did you book your test?', `the email asks "${mail.subject}" and not "Did you book your test?"`)
  const booked = () => kept('the test day they picked', () => personNow(ctx, who), p => p.step === 'studying' && p.dates.exam_at === `${day}T10:00`)   // P1276: the course isn't done, so they stay in it
  const did = await byLink(ctx, 'emailtap', linkIn(mail, 'booked'), { wide }, async page => {
    const form = `${today} [data-one="ask"] .ow-form`
    const save = async () => {
      await shows(page, form, 'it never asked which day')
      await pick(page, page.locator(`${form} button[aria-label^="What day?"]`), dayDate(day)); await pick(page, page.locator(`${form} button[aria-label^="What time?"]`), '10:00 AM')
      await page.locator(`${form} [data-own-save]`).click()
      await shows(page, `${today} [data-own-saved]`, 'it never said Saved')
      const s = await page.locator('[data-own-saved]').innerText(); must(s.includes(said), `it says "${s.replace(/\s+/g, ' ')}" and not "${said}"`)
      await booked()
    }
    await step(page, 'tapped Pick the day in the email', async () => {
      await getIn(page, 'back', '[data-open-mine]'); await shows(page, form, 'it never asked which day')
      // On purpose (PathLink.jsx, tapped): the tap is tried as an answer first, the server says a day is missing, and the page asks for it. Nobody sees that no.
      page.problems.splice(0, page.problems.length, ...page.problems.filter(p => p.saw !== 'POST rpc/recruit_save answered 400'))
      must(!(await personNow(ctx, who)).dates.exam_at, 'it saved something before they picked a day')
    })
    await step(page, 'picked their test day and tapped Save', save)
    await step(page, 'tapped Undo on their test day', async () => {
      await page.locator('[data-own-undo]').click(); await gone(page, '[data-own-saved]', 'it still says Saved')
      await kept('that they took it back', () => personNow(ctx, who), p => p.step === 'studying' && !p.dates.exam_at)
    })
    await step(page, 'picked their test day again after Undo', save)
  })
  await use(ctx, 'emailtap', lead, { wide, path: LIST }, async page => {
    const row = async w => (await page.locator(rowOf(w)).innerText()).replace(/\s+/g, ' '), told = new RegExp(`Robot tapped “${said}”, \\d{1,2}:\\d\\d [AP]M`)
    if (did) {
      await step(page, 'looked at the Agents list after a recruit answered', async () => { await find(page, who); must(told.test(await row(who)), `under them it says "${await row(who)}" and not what they tapped and when`) })
      await step(page, 'opened the page of a recruit who answered', async () => {
        await openPerson(page, who)
        await shows(page, '[data-own-know]', 'nothing says how we know'); must(told.test(await page.locator('[data-own-know]').innerText()), 'it doesn\'t say what they tapped and when')
        must(!await page.locator('[data-tracker-person] :is([data-ask][data-status="open"], [data-check-step], [data-same])').count() && !/Did Robot pass\?/.test(await text(page)), 'the page asks the leader a question')
      })
      await step(page, 'opened the bell after a recruit answered', async () => {
        await go(page, '/agent'); await page.locator('button[aria-label^="Notifications"]:visible').first().click()
        await shows(page, '.is-notif, [role="dialog"]:has-text("Notifications")', 'the bell never opened'); await settle(page)
        // P1300: the bell also has who waits for this leader, like somebody from another job who asked for help. Only this recruit counts.
        must(!await page.locator(`.tn-needs:not([data-turns]), [data-ask][data-status="open"], [data-turn-person="${who.person}"], [data-turn-line="${who.person}"]`).count(), 'the bell asks the leader a question')
      })
      await go(page, LIST)
    }
    await step(page, 'looked at someone with no portal and no email', async () => {
      await find(page, alone); must(/No way to reach Robot/.test(await row(alone)), `under them it says "${await row(alone)}" and not "No way to reach"`)
      await openPerson(page, alone); must(/No way to reach Robot/.test(await page.locator('[data-own-know]').innerText()), 'their page doesn\'t say there is no way to reach them')
      await page.locator('[data-own-email]').click(); await page.locator('[data-own-person] input[type="email"]').fill(alone.email)
      const b = page.locator('[data-own-send]'); must(/^Send Robot’s portal$/.test((await b.innerText()).trim()) && await b.isEnabled(), 'there is no button to send their portal')
    })
  })
} }

// P1276: where the state lets them, the test is booked on day one, for right after week 2, and the course goes on.
const dayone = { area: 'recruits', does: 'books the state test on day one, stays in the course, and the leader sees both', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('dayone', wide) }), day = dayOf(inDays(16))
  await setPerson(ctx, who, { handler: lead.id, done: starting(lead), dates: { course_start: dayOf(new Date()) } })
  await setPortal(ctx, who, { info: { state: 'Texas' }, sent_at: ago(1), opened_at: ago(1), hello_at: ago(1) })
  const did = await use(ctx, 'dayone', who, { wide, allow: [{ rpc: ['recruit_save'] }], path: '/recruit' }, async page => {
    await step(page, 'looked at Today on the first day', async () => {
      await words(page, /Due today: chapter 1\b/, 'nothing says chapter 1 is due today')
      await shows(page, `${today} [data-meanwhile="exam_booked"]`, 'it doesn\'t say they can book their test already')
    })
    await step(page, 'booked their test on the first day', async () => {
      await page.locator('[data-meanwhile="exam_booked"] button').click(); await page.locator('[data-step="exam_booked"] [data-step-done]').click()
      await pick(page, page.locator('button[aria-label^="Day:"]'), dayDate(day)); await pick(page, page.locator('button[aria-label^="Time:"]'), '10:00 AM')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await kept('the test day they booked, with the course still open', () => personNow(ctx, who), p => p.step === 'studying' && p.dates.exam_at === `${day}T10:00`)
    })
    await step(page, 'went back to Today after booking', async () => {
      await tab(page, 'today'); await words(page, /Due today: chapter 1\b/, 'chapter 1 isn\'t due any more, only because they booked their test')
      must(!await page.locator('[data-meanwhile="exam_booked"]').count(), 'it still says they can book their test')
    })
  })
  if (did) await use(ctx, 'dayone', lead, { wide, path: LIST }, page => step(page, 'looked at a recruit who booked on the first day', async () => {
    await openPerson(page, who); const it = page.locator('[data-tracker-person]')
    await until(page, 'it doesn\'t say they are in the course', async () => /Step 2 of 7 · The course/.test(await it.innerText()), 12e3)
    must((await it.innerText()).includes(dayDate(day)), 'the test date isn\'t on their page')
  }))
} }

// P1276: the end of the road, in Eterna's order. Orientation waits for the leader's form, and the leader clears them after everything else.
const laststeps = { area: 'recruits', does: 'as a leader, sends Eterna the form; the recruit signs up for orientation and sign off; the leader clears them, and only then can they be an agent', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('finisher', wide) }), end = dayOf(new Date()), OPEN = ['upline', 'orientation', 'sign_off', 'cleared']
  await setPerson(ctx, who, { handler: lead.id, step: 'signoff', npn: `2002${String(Date.now()).slice(-6)}`, states: ['OK', 'TX'], training: ['a', 'b', 'c', 'd', 'e', 'f'], done: { ...doneOf(PATH.filter(i => !OPEN.includes(i.key)), lead), ...doneOf(RECORDINGS.map(([k]) => ({ key: `rec_${k}` })), lead) }, dates: { exam_result: 'passed', course_start: dayOf(inDays(-30)) } })
  await setPortal(ctx, who, { sent_at: ago(30), opened_at: ago(30), hello_at: ago(30), course: { at: now(), final: 'passed', list: Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, end })) } })
  const need = k => `[data-need="${k}"]`, change = [{ rpc: ['team_tracker_change'] }], mine = [{ rpc: ['recruit_save'] }]
  const has = (what, k, on = true) => kept(what, async () => ({ ...(await personNow(ctx, who)).done, ...(await portalNow(ctx, who)).done }), d => !!d[k] === on)
  const notYet = async page => must(!await page.locator('[data-make]').count(), 'they can be made an agent with a step still open')
  // one step with a date: opens the question, takes the first day it offers, saves it
  const sign = async (page, k, label) => {
    await shows(page, `${today} [data-one="${k}"]`, 'Today asks for something else'); await page.locator(`${today} [data-step-done="${k}"]`).click()
    await pick(page, page.locator(`button[aria-label^="${label}:"]`)); await page.getByRole('button', { name: 'Save', exact: true }).click()
    await has('that they signed up', k)
  }
  const waited = await use(ctx, 'laststeps', who, { wide, path: '/recruit' }, page => step(page, 'looked for orientation before their leader sent the form', async () => {
    await shows(page, `${today} [data-one="leader"]`, 'Today doesn\'t say it\'s their leader\'s turn')
    await go(page, '/recruit/steps/train'); const it = page.locator('[data-step="orientation"]'); await it.waitFor()
    must(/Your leader sends one form first/.test(await it.innerText()), 'orientation doesn\'t say what it waits for'); must(!await it.locator('[data-step-done]').count(), 'they can sign up before the form is in')
  }))
  const sent = waited && await use(ctx, 'laststeps', lead, { wide, allow: change, path: LIST }, page => step(page, 'marked the form to Eterna as sent, took it back and marked it again', async () => {
    await openPerson(page, who); await shows(page, need('upline'), 'the form isn\'t on the leader\'s list'); await notYet(page)
    must(!await page.locator(need('cleared')).count(), 'it already asks the leader to clear them')
    const done = async () => { await page.locator(`${need('upline')} button.fx-pillbtn`).click(); await gone(page, need('upline'), 'it stayed on the list'); await has('that the form was sent', 'upline') }
    await done(); await page.locator('[data-undo-mine]').click(); await shows(page, need('upline'), 'Undo didn\'t put it back'); await has('that it was taken back', 'upline', false); await done()
  }))
  const signed = sent && await use(ctx, 'laststeps', who, { wide, allow: mine, path: '/recruit' }, async page => {
    await step(page, 'signed up for orientation', () => sign(page, 'orientation', 'It starts'))
    await step(page, 'signed up for their sign off', () => sign(page, 'sign_off', 'Session'))
    await step(page, 'looked at Today with every step of their own done', () => shows(page, `${today} [data-one="leader"]`, 'Today doesn\'t say it\'s their leader\'s turn'))
  })
  if (signed) await use(ctx, 'laststeps', lead, { wide, allow: change, path: LIST }, page => step(page, 'cleared a recruit for calls', async () => {
    await openPerson(page, who); await shows(page, need('cleared'), 'it doesn\'t ask the leader to clear them'); await notYet(page)
    await page.locator(`${need('cleared')} button.fx-pillbtn`).click(); await shows(page, '[data-make]', 'there is no Make an agent button once everything is done'); await has('that they were cleared', 'cleared')
  }))
} }

const makeagent = { area: 'recruits', does: 'makes a finished recruit an agent for $0; the email signs them in, they pick a password and land in the agent portal', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('ready', wide) }), end = dayOf(new Date()); let mail
  await setPerson(ctx, who, { handler: lead.id, step: 'contracting', npn: `2001${String(Date.now()).slice(-6)}`, states: ['OK', 'TX'], training: ['a', 'b', 'c', 'd', 'e', 'f'], done: { ...doneOf(PATH, lead), ...doneOf(RECORDINGS.map(([k]) => ({ key: `rec_${k}` })), lead) }, dates: { exam_result: 'passed', course_start: dayOf(inDays(-20)) } })
  await setPortal(ctx, who, { sent_at: ago(20), opened_at: ago(20), hello_at: ago(20), course: { at: now(), final: 'passed', list: Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, end })) } })
  await read(ctx.db.from('profiles').update({ terms_accepted_at: null, timezone_confirmed_at: null }).eq('id', who.id).select('id').single(), 'account')   // a real recruit never had these
  const made = await use(ctx, 'makeagent', lead, { wide, allow: [{ fn: ['recruit-path:agent_look', 'recruit-path:agent'] }], path: LIST }, async page => {
    await step(page, 'opened Make an agent for a recruit who did every step', async () => {
      await openPerson(page, who)
      await shows(page, '[data-make]', 'there is no Make an agent button'); await page.locator('[data-make]').click()
      await shows(page, '[data-make-in]:not([data-make-in="wait"])', 'it never said what it costs')
      const kind = await page.locator('[data-make-in]').getAttribute('data-make-in')
      must(kind !== 'price', 'it asks to pay for a Dialer. The robot stopped there and bought nothing')
      must(kind === 'free' && /\$0(?!\d|\.)/.test(await page.locator('[data-make-cost]').innerText()), `"${(await page.locator('[data-make-in]').innerText()).slice(-160)}"`)
    })
    await step(page, 'tapped Make an agent', async () => {
      await page.locator('[data-make-yes]').click()
      await shows(page, '[data-portal="agent"]', 'the page never said they are an agent now', 40e3)
      await kept('the recruit as an agent', () => read(ctx.db.from('profiles').select('role, npn, is_test, billing_exempt').eq('id', who.id).single(), 'new agent'), p => p.role === 'agent' && p.npn && p.is_test && p.billing_exempt)
      must((await personNow(ctx, who)).agent_id === who.id, 'their row on the Agents list isn\'t tied to the new agent')
      must((await read(ctx.db.from('agent_team_members').select('role').eq('agent_id', who.id), 'team')).length === 1, 'the new agent isn\'t on the team')
      for (const t of ['lead_spend_charges', 'dialer_subscriptions']) must(!(await read(ctx.db.from(t).select('agent_id').eq('agent_id', who.id), t)).length, `something was charged (${t})`)
      await shows(page, '[data-no-pass]', 'it doesn\'t say they still have to pick a password')
    })
    mail = await step(page, 'waited for the "You\'re in" email', () => waitForMail(who.email, { subject: /^You’re in/ }))
  })
  if (!made) return
  const ok = await byLink(ctx, 'makeagent', linkIn(mail), { wide, allow: [{ auth: ['password'] }] }, async page => {
    page.who = 'new agent'
    await step(page, 'opened the "You\'re in" email', async () => {
      await shows(page, '[data-gate="youin"]', 'the "You\'re in" page never showed')
      must(/Pick a password/.test(await text(page)) && await page.locator('[data-password]').isVisible(), 'it doesn\'t ask for a password')
      must(!/Forgot (your )?password/i.test(await text(page)), 'it says Forgot password'); must(!await page.locator('input[type="email"]').count(), 'it wants them to sign in')
    })
    await step(page, 'picked a password as a new agent', async () => {
      await page.locator('[data-password]').fill(`${crypto.randomUUID()}Aa1!`)   // made here, used once, kept nowhere
      await page.locator('[data-youin-go]').click()
      await until(page, 'the agent portal never opened', async () => /^\/agent/.test(new URL(page.url()).pathname) && await page.locator(small(wide) ? '.ma-tabbar' : '.fx-top').first().isVisible(), 40e3)
      await settle(page); must(!/Forgot (your )?password/i.test(await text(page)), 'it says Forgot password')
      must(await read(ctx.db.rpc('recruit_has_pass', { p_person: who.person }), 'their password'), 'the password they picked wasn\'t saved')
    })
  })
  if (ok) await use(ctx, 'makeagent', lead, { wide, path: LIST }, page => step(page, 'looked at a new agent who picked their password', async () => {
    await openPerson(page, who); await shows(page, '[data-portal="agent"]', 'it doesn\'t say they are an agent now')
    must(!await page.locator('[data-no-pass]').count(), 'it still says they haven\'t picked a password')
  }))
} }

// A one-page PDF with nothing on it.
const PDF = { name: 'robot certificate.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF') }
const leaderfile = { area: 'recruits', does: 'as a leader, adds a file for a recruit; the recruit finds it under Your files and opens it', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('papers', wide) })
  await setPerson(ctx, who, { handler: lead.id, done: starting(lead), dates: { course_start: dayOf(new Date()) } }); await setPortal(ctx, who, { sent_at: ago(1), opened_at: ago(1), hello_at: ago(1) })
  const added = await use(ctx, 'leaderfile', lead, { wide, allow: [{ fn: ['recruit-path:lead_file_new', 'recruit-path:lead_file_done'], storage: true }], path: LIST }, page => step(page, 'added a file for a recruit', async () => {
    await openPerson(page, who)
    await pick(page, page.locator('[data-new-file] button').first(), 'Certificate')   // the first one that says so: the plain course certificate
    await page.locator('[data-new-file] input[type="file"]').setInputFiles(PDF)
    await words(page, /Added to Robot’s files/, 'it never said it was added', 40e3)
    await shows(page, '[data-path-files]', 'the file isn\'t on their page')
    must(/Certificate\s*Robot added this/.test(await page.locator('[data-path-files]').innerText()), 'it doesn\'t say who added it')
    await kept('the file', () => read(ctx.db.from('team_path_files').select('kind, ready, by_name').eq('person_id', who.person), 'file'), f => f.length === 1 && f[0].ready && f[0].kind === 'Certificate' && f[0].by_name === lead.name)
  }))
  if (added) await use(ctx, 'leaderfile', who, { wide, allow: [{ fn: ['recruit-path:file'] }], path: '/recruit' }, async page => {
    await step(page, 'looked for the file their leader added under Your files', async () => {
      await tab(page, 'info'); await group(page, 'files', 'Your files')
      must(/Certificate\s*Robot added this/.test(await page.locator('[data-group="files"]').innerText()), 'the file isn\'t there, or it doesn\'t say who added it')
    })
    await step(page, 'opened the file their leader added', async () => {
      const [got] = await Promise.all([page.waitForEvent('download'), page.locator('[data-group="files"] li button').first().click()]), parts = []
      for await (const c of await got.createReadStream()) parts.push(c)
      must(Buffer.concat(parts).equals(PDF.buffer), 'what opened isn\'t the file that was added')
    })
  })
} }

// P1239: forms fill themselves. The recruit says yes once, the leader answers what only they know and looks at the picture, and a stand-in bot
// fills in the practice pages in between. Nothing goes to Eterna: a test team only ever gets the practice pages.
const forms = { area: 'recruits', does: 'the recruit says yes to their forms, the bot fills them in on practice pages, the leader checks and sends them, and the recruit sees Sent for you', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('signer', wide) }), end = dayOf(new Date()), OPEN = ['upline', 'orientation', 'sign_off', 'cleared'], file = `${who.person}/${crypto.randomUUID()}.pdf`
  await setPerson(ctx, who, { handler: lead.id, step: 'signoff', npn: `2003${String(Date.now()).slice(-6)}`, states: ['OK', 'TX', 'AZ', 'CO', 'FL', 'GA', 'MD', 'MI', 'NC', 'OH', 'PA'], carriers: [{ name: 'Americo', status: 'Completed' }], training: ['a', 'b', 'c', 'd', 'e', 'f'], done: { ...doneOf(PATH.filter(i => !OPEN.includes(i.key)), lead), ...doneOf(RECORDINGS.map(([k]) => ({ key: `rec_${k}` })), lead) }, dates: { exam_result: 'passed', course_start: dayOf(inDays(-30)) } })
  await setPortal(ctx, who, { sent_at: ago(30), opened_at: ago(30), hello_at: ago(30), agreed_at: ago(20), info: { first: 'Robot', last: first(who), email: who.email, phone: phone().slice(2), state: 'Oklahoma' }, course: { at: now(), final: 'passed', list: Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, end })) } })
  const up = await ctx.db.storage.from('recruit-files').upload(file, PDF.buffer, { contentType: 'application/pdf' }); if (up.error) throw new Error(`certificate: ${up.error.message}`)
  await read(ctx.db.from('team_path_files').insert({ person_id: who.person, kind: 'Academy certificate', name: PDF.name, path: file, ready: true }), 'certificate')
  let bot
  const jobNow = f => read(ctx.db.from('form_jobs').select('status, practice, how, pic').eq('person_id', who.person).eq('form', f).maybeSingle(), 'their form'), LEAD = [{ rpc: ['forms_do'], fn: ['recruit-path:form_pic', 'recruit-path:forms_wake'] }]
  const round = (page, did, want) => step(page, did, async () => { bot ??= await formsBot(ctx, page.context().browser()); const got = await bot.round(); must(got.includes(want), `the bot did "${got.join(', ') || 'nothing'}" and not "${want}"`) })
  await ctx.sql(`insert into form_teams (team_id, is_on) values ('${ctx.team}', true) on conflict (team_id) do update set is_on = true`)
  const said = await use(ctx, 'forms', who, { wide, allow: [{ rpc: ['recruit_save'] }], path: '/recruit' }, async page => {
    await step(page, 'said yes to having their forms sent', async () => {
      await shows(page, '[data-forms-nudge]', 'Today doesn\'t ask about their forms'); await page.locator('[data-forms-nudge]').click()
      await shows(page, '[data-forms-yes]', 'there is no button to say yes'); must(/Who gets it: Eterna/.test(await text(page)), 'it doesn\'t say who gets each form')
      await page.locator('[data-forms-yes]').click(); await shows(page, '[data-take-back="upline"]', 'it never said they said yes')
      await kept('their yes to each form', () => read(ctx.db.from('form_oks').select('form, off_at').eq('person_id', who.person), 'yes'), l => ['upline', 'orientation'].every(f => l.some(x => x.form === f && !x.off_at)))
    })
    await step(page, 'took one back and said yes again', async () => {
      const off = on => kept('that they took it back', () => read(ctx.db.from('form_oks').select('off_at').eq('person_id', who.person).eq('form', 'orientation').single(), 'yes'), x => !!x.off_at === on)
      await page.locator('[data-take-back="orientation"]').click(); await off(true); await page.locator('[data-yes-after-all="orientation"]').click(); await off(false)
    })
  })
  const sent = said && await use(ctx, 'forms', lead, { wide, allow: LEAD, path: LIST }, async page => {
    const row = (f, s) => `[data-form="${f}"][data-state="${s}"]`, open = async (f, s) => { await openPerson(page, who); await shows(page, row(f, s), `the ${f} form isn't at "${s}"`); if (!await page.locator(`${row(f, s)} [aria-expanded="true"]`).count()) await page.locator(`${row(f, s)} .f39-row`).click() }
    const check = async (f, name) => {
      await go(page, LIST); await open(f, 'check'); await shows(page, '[data-form-picture]', 'the picture of the form never came', 40e3); await page.locator('[data-send-form]').click()
      await kept('that they said send', () => jobNow(f), j => j.status === 'send'); await round(page, `the bot sent the ${name}`, `send ${name}`)
      await kept('the form as sent', () => jobNow(f), j => j.status === 'sent' && j.how === 'bot' && j.practice); await kept('the step as done', () => personNow(ctx, who), p => !!p.done[f])
      await kept('the picture of the page that says so', () => read(ctx.db.from('team_path_files').select('kind').eq('person_id', who.person).eq('kind', 'Form confirmation'), 'file'), l => l.length >= 1)
    }
    await step(page, 'answered the questions on Eterna\'s form about a recruit', async () => {
      await open('upline', 'wait'); const qs = page.locator('[data-ask]'), n = await qs.count(); must(n === 9, `it asks ${n} questions and not 9`)
      for (let i = 0; i < n; i++) await qs.nth(i).locator('[role=radio]').first().click()
      await page.locator('[data-save-answers]').click(); await shows(page, row('upline', 'ready'), 'it never said the form is ready')
    })
    await round(page, 'the bot filled in their form', 'fill New Inbound Agent Submission'); await step(page, 'looked over a filled-in form and sent it', () => check('upline', 'New Inbound Agent Submission'))
    await kept('orientation, filled in right after', () => jobNow('orientation'), j => j.status === 'check')   // the same round goes on with the next form
    await step(page, 'looked over orientation and sent it', () => check('orientation', 'New Agent Orientation'))
    await round(page, 'the bot looked for more', undefined).catch(e => { if (!/nothing/.test(e.saw || '')) throw e })   // nothing left: never sent twice
  })
  if (sent) await use(ctx, 'forms', who, { wide, path: '/recruit' }, page => step(page, 'looked for "Sent for you"', async () => {
    await go(page, '/recruit/info/forms'); await words(page, /Sent for you/, 'nothing says their forms were sent'); must(await page.locator('[data-my-form][data-state="sent"]').count() === 2, 'it doesn\'t show both forms as sent')
  }))
} }

// P1301: Eterna sent their form back. Their leader reads what Eterna wants, they read the same words on top of their page, and once they say it's fixed
// the leader's line is gone.
const fixit = { area: 'recruits', does: 'has something to fix for Eterna: their leader reads what, they read it on their own page and tap I fixed it', async run(ctx, wide) {
  const lead = await boss(ctx), who = await ctx.fresh('recruit', { as: as('fixer', wide) }), says = 'The voided check is blurry. Upload a new one.', today_ = dayOf(new Date())
  await setPerson(ctx, who, { handler: lead.id, step: 'contracting', npn: `2004${String(Date.now()).slice(-6)}`, states: ['OK', 'TX'], done: doneOf(PATH.slice(0, PATH.findIndex(i => i.key === 'eterna_form')), lead), dates: { exam_result: 'passed', course_start: dayOf(inDays(-30)) },
    eterna: { status: 'Needs Agent Correction', at: today_, on: today_, asked: now(), fix: says }, eterna_kept: { onboarding: now() } })
  await setPortal(ctx, who, { sent_at: ago(30), opened_at: ago(30), hello_at: ago(30), course: { at: now(), final: 'passed', list: Array.from({ length: CHAPTERS }, (_, i) => ({ n: i + 1, end: today_ })) } })
  const line = `[data-turn-line="${who.person}"]`, open = `[data-turn="fix"][data-turn-person="${who.person}"]`, sees = async (page, css) => page.locator(css).first().isVisible()
  const fixed = on => kept(on ? 'that they fixed it' : 'that it isn\'t fixed yet', () => read(ctx.db.from('team_people').select('fixed_at').eq('id', who.person).single(), 'recruit'), r => !!r.fixed_at === on)
  const told = await use(ctx, 'fixit', lead, { wide, path: LIST }, page => step(page, 'as their leader, read what Eterna wants fixed', async () => {
    await until(page, 'it isn\'t under "Needs you"', async () => { if (!await sees(page, line) && !await sees(page, open) && await sees(page, '.tn-else')) await page.locator('.tn-else').first().click(); return await sees(page, line) || sees(page, open) })
    if (!await sees(page, open)) await page.locator(line).first().click()
    await shows(page, open, 'the line doesn\'t open'); must((await page.locator(open).first().innerText()).includes(says), 'it isn\'t in Eterna\'s own words')
  }))
  const did = told && await use(ctx, 'fixit', who, { wide, allow: [{ rpc: ['recruit_save'] }], path: '/recruit' }, async page => {
    const note = '[data-fix="open"]', said = '[data-fix="said"]'
    await step(page, 'read what Eterna wants fixed', async () => { await shows(page, note, 'it isn\'t on top of their page'); must((await page.locator(note).innerText()).includes(says), 'it isn\'t in Eterna\'s own words') })
    await step(page, 'tapped I fixed it, took it back and tapped it again', async () => {
      await page.locator('[data-fixed]').click(); await shows(page, said, 'it doesn\'t say that Eterna looks at it now'); await fixed(true)
      await page.locator('[data-fixed-undo]').click(); await shows(page, note, 'Not fixed yet didn\'t bring it back'); await fixed(false)
      await page.locator('[data-fixed]').click(); await shows(page, said, 'the second time it didn\'t save'); await fixed(true)
    })
  })
  if (did) await use(ctx, 'fixit', lead, { wide, path: LIST }, page => step(page, 'as their leader, looked again after they fixed it', async () => {
    await find(page, who); await settle(page)   // another line about them is fine: with this out of the way, the leader's next turn shows
    must(!(await page.locator(`${line}, ${open}`).allInnerTexts()).some(t => /needs something/.test(t)), 'it still says that Eterna needs something from them')
  }))
} }

export const jobs = { send, marcus, emailtap, dayone, laststeps, makeagent, leaderfile, forms, fixit }
