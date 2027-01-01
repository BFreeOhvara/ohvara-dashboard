// P1278: "Are you licensed?" on Create account and on an agent invite, the right portal behind each answer, and putting a wrong pick right.
// P1300: what a licensed person finds there, the way to the first sale, and that their leader hears it when they're stuck.
import { randomBytes } from 'node:crypto'
import { emailFor } from '../lib.mjs'
import { Size, boss, go, gone, inDays, kept, must, phone, read, shows, sleep, step, text, until, use, words } from './kit.mjs'

const JOIN = { fn: ['claim-invite:check', 'claim-invite:claim'], auth: ['signin'] }, FIX = { rpc: ['recruit_fill'] }, NOT_YET = { fn: ['recruit-path:not_licensed'], auth: ['verify', 'logout'] }   // that closes every sign-in, and a new one opens the recruit portal
const WAY = { rpc: ['my_way_save'] }, ANSWER = { rpc: ['turn_answer'] }, FIRST = { rpc: ['save_my_agent_settings'], table: ['PATCH profiles'] }   // FIRST: a phone saves its time zone the first time it's opened
const PORTAL = /set this up for you|is your leader/   // their first look at it, or the page after
const cap = s => s[0].toUpperCase() + s.slice(1)
// Its own word every time: these people make their account on the page, so a second go can't use the first one's email.
let n = 0
const word = (what, wide) => `${what}${Size(wide).toLowerCase()}${String.fromCharCode(97 + (n++ % 26))}`
const account = (ctx, email) => read(ctx.db.from('profiles').select('id, role').eq('email', email).maybeSingle(), 'their account')
const answer = (ctx, id) => read(ctx.db.from('licensed_answers').select('licensed, how').eq('user_id', id).maybeSingle(), 'their answer')
const onTeam = (ctx, id) => read(ctx.db.from('agent_team_members').select('team_id').eq('agent_id', id).maybeSingle(), 'their team')
const row = (ctx, email) => read(ctx.db.from('team_people').select('id, team_id, step, agent_id').eq('email', email), 'their row')

// A leader's email invite. The email itself is another job's; this one starts where it's opened.
async function invite(ctx, lead, as) {
  const token = randomBytes(18).toString('hex'), email = emailFor(ctx.run, as)
  await read(ctx.db.from('rep_invites').insert({ token, role: 'agent', created_by: lead.id, team_id: ctx.team, channel: 'email', invited_email: email, expires_at: inDays(2) }).select('id').single(), 'invite')
  return { path: `/join?t=${token}`, email, last: `${cap(as)} ${cap(ctx.run.id)}` }
}
const send = page => page.locator('form button[type="submit"]').first().click()
// The question: nothing is picked for them, and there is no going on without an answer.
async function asked(page) {
  await shows(page, '[data-licensed-ask]', 'it never asked if they\'re licensed')
  must(!await page.locator('[data-licensed]:checked').count(), 'an answer was picked for them already')
  await send(page); await words(page, /Tell us if you’re licensed/, 'it let them go on without an answer')
}
// Fills in the form with one answer, and confirms it.
async function join(page, inv, yes) {
  await page.locator(`[data-licensed="${yes ? 'yes' : 'no'}"]`).check({ force: true })
  for (const [k, v] of [['given-name', 'Robot'], ['family-name', inv.last], ['tel', phone().slice(2)], ['new-password', `Robot-${randomBytes(6).toString('hex')}-1`]]) await page.fill(`input[name="${k}"]`, v)
  await page.locator('form input[type="checkbox"]').first().check({ force: true })
  await send(page); await shows(page, '[data-licensed-sure]', 'it never asked them to confirm')
  must((yes ? /You’re licensed, right\?/ : /You’re not licensed yet, right\?/).test(await text(page)), 'the confirm doesn\'t repeat their answer')
  await sleep(500); await page.locator('[data-sure="yes"]').click()
}

const signup = { area: 'recruits', does: 'opens Create account: it asks if they\'re licensed, and won\'t go on without an answer', async run(ctx, wide) {
  await use(ctx, 'signup', null, { wide, path: '/signup', who: 'someone new' }, page => step(page, 'opened Create account', () => asked(page)))
} }

const joinyes = { area: 'recruits', does: 'joins a team from an invite, licensed: the agent portal, on that team', async run(ctx, wide) {
  const inv = await invite(ctx, await boss(ctx), word('yes', wide))
  await use(ctx, 'joinyes', null, { wide, allow: [JOIN, WAY], path: inv.path, who: 'someone invited' }, async page => {
    await step(page, 'opened an invite', () => asked(page))
    await step(page, 'joined as licensed', async () => {
      await join(page, inv, true); await until(page, 'the agent portal never opened', async () => /\/agent/.test(page.url()), 40e3)
      const p = await kept('their account', () => account(ctx, inv.email), p => p.role === 'agent'); await kept('their answer', () => answer(ctx, p.id), a => a.licensed === true)
      await kept('their team', () => onTeam(ctx, p.id), t => t.team_id === ctx.team)
    })
  })
} }

const joinno = { area: 'recruits', does: 'joins a team from an invite, not licensed yet: the recruit portal. Then the leader sees it and says they are licensed', async run(ctx, wide) {
  const lead = await boss(ctx), inv = await invite(ctx, lead, word('no', wide)); let who
  const joined = await use(ctx, 'joinno', null, { wide, allow: [JOIN], path: inv.path, who: 'someone invited' }, page => step(page, 'joined as not licensed yet', async () => {
    await shows(page, '[data-licensed-ask]', 'it never asked if they\'re licensed')
    await join(page, inv, false); await until(page, 'the recruit portal never opened', async () => /\/recruit/.test(page.url()) && PORTAL.test(await text(page)), 40e3)
    const p = await kept('their account', () => account(ctx, inv.email), p => p.role === 'recruit'); must(!await onTeam(ctx, p.id), 'they\'re on the team as an agent already')
    const rows = await row(ctx, inv.email); must(rows.length === 1 && rows[0].team_id === ctx.team && !rows[0].agent_id, `they're on the list ${rows.length} times`); who = rows[0].id
  }))
  if (joined) await use(ctx, 'joinno', lead, { wide, allow: [FIX], path: `/agent/team?tab=agents&person=${who}` }, page => step(page, 'as their leader, said they\'re licensed already', async () => {
    await shows(page, '[data-said-licensed="no"]', 'the leader never saw that they aren\'t licensed yet'); await page.locator('[data-said-fix]').click(); await page.locator('[data-said-yes]').click()
    await kept('the step they\'re at', () => row(ctx, inv.email), r => r.length === 1 && r[0].step === 'contracting')
    await shows(page, '[data-said-licensed="yes"]', 'their page never changed')
  }))
} }

const wrongpick = { area: 'recruits', does: 'as a new agent, says in Settings that they aren\'t licensed yet: the recruit portal, on the same row', async run(ctx, wide) {
  const who = await ctx.fresh('empty', { as: word('wrong', wide) })
  await use(ctx, 'wrongpick', who, { wide, allow: [NOT_YET], path: '/settings' }, page => step(page, 'said in Settings that they aren\'t licensed yet', async () => {
    await shows(page, '[data-not-yet]', 'Settings doesn\'t have "Not licensed yet?"'); await page.locator('[data-not-yet] button').first().click()
    await shows(page, '[data-not-yet-yes]', 'it never asked them to confirm'); await page.locator('[data-not-yet-yes]').click()
    await until(page, 'the recruit portal never opened', async () => /\/recruit/.test(page.url()) && PORTAL.test(await text(page)), 40e3)
    await kept('what they are now', () => account(ctx, who.email), p => p.role === 'recruit'); must(!await onTeam(ctx, who.id), 'they\'re still on the team as an agent')
    const rows = await row(ctx, who.email); must(rows.length === 1, `they're on the list ${rows.length} times`)
    await go(page, '/agent/leads'); must(!/\/agent\/leads/.test(page.url()), 'the agent portal still opens')
  }))
} }

// P1300: the first step on their Overview, then "I'm stuck". It's with their leader at once, and the answer is on their page.
const way = { area: 'recruits', does: 'joins licensed, types their license number on Overview, then says they\'re stuck. Their leader answers, and they see it', async run(ctx, wide) {
  const lead = await boss(ctx), as = word('way', wide), inv = await invite(ctx, lead, as), npn = String(90000000 + Math.floor(Math.random() * 9e6)), stuck = `The robot can't open ${ctx.run.id}`, says = `Try it again, ${ctx.run.id}`; let who
  const card = '[data-way]', mine = () => read(ctx.db.from('team_people').select('id, npn, step, agent_id').eq('email', inv.email).maybeSingle(), 'their row')
  const turn = key => read(ctx.db.from('path_turns').select('key, note').eq('person_id', who.id).eq('key', key).maybeSingle(), 'what waits for their leader')
  const asked1 = await use(ctx, 'way', null, { wide, allow: [JOIN, WAY, FIRST], path: inv.path, who: 'someone invited' }, async page => {
    await step(page, 'joined as licensed', async () => {
      await shows(page, '[data-licensed-ask]', 'it never asked if they\'re licensed'); await join(page, inv, true)
      await until(page, 'the agent portal never opened', async () => /\/agent/.test(page.url()), 40e3)
      await shows(page, `${card}, .ai-intro-x`, 'Overview never opened', 40e3)
      // what every new person gets on top: the welcome video on a computer, "Get the Ohvara app" on a phone
      const top = page.locator('.ai-intro-x, [role="dialog"]:has-text("Get the Ohvara app") button[aria-label="Close"]')
      for (let n = 0; n < 8; n++) { await sleep(700); if (await top.count()) await top.first().click().catch(() => {}) }
      await shows(page, card, 'the way to the first sale isn\'t on their Overview', 40e3)
      must(!/course|get(ting)? licensed|state exam/i.test(await page.locator(card).innerText()), 'it talks about getting licensed to somebody who is')
    })
    await step(page, 'typed their license number on Overview', async () => {
      await page.locator(`${card} [data-step-done]`).first().click(); await page.locator('[role="dialog"] [data-npn]').fill(npn)
      must(await page.locator('[role="dialog"] [data-ask-save]').isDisabled() === !await page.locator('[role="dialog"] [data-pick-states] button[aria-pressed="true"]').count(), 'it lets them go on without a state')
      if (!await page.locator('[role="dialog"] [data-pick-states] button[aria-pressed="true"]').count()) await page.locator('[role="dialog"] [data-pick-states] button[aria-label="Texas"]').click()
      await page.locator('[role="dialog"] [data-ask-save]').click()
      who = await kept('their license number', mine, r => r.npn === npn)
    })
    await step(page, 'said they\'re stuck', async () => {
      await page.keyboard.press('Escape'); await page.locator('[data-way-stuck]').click(); await page.locator('[role="dialog"] [role="radiogroup"] button').last().click(); await page.locator('[role="dialog"] textarea').fill(stuck)
      await page.locator('[role="dialog"] [data-help-send]').click(); await shows(page, '[data-stuck]', 'their page never said that their leader knows')
      await kept('that they\'re stuck', () => turn('stuck'), t => t.note?.includes(stuck))
    })
  })
  const answered = asked1 && await use(ctx, 'way', lead, { wide, allow: [ANSWER], path: '/agent/team?tab=agents' }, page => step(page, 'as their leader, answered somebody who\'s stuck', async () => {
    const line = `[data-turn-line="${who.id}"]`, open = `[data-turn="stuck"][data-turn-person="${who.id}"]`
    await until(page, 'it isn\'t under "Needs you"', async () => await page.locator(line).first().isVisible() || page.locator(open).first().isVisible())
    if (!await page.locator(open).first().isVisible()) await page.locator(line).first().click()
    await page.locator(`${open} [data-turn-answer]`).click(); await page.locator(`${open} [data-turn-words]`).fill(says); await page.locator(`${open} [data-turn-send]`).click()
    await gone(page, open, 'it stayed under "Needs you" after the answer')
  }))
  if (answered) await use(ctx, 'way', { id: who.agent_id, email: inv.email }, { wide, allow: [WAY, FIRST], path: '/agent' }, page => step(page, 'saw their leader\'s answer on Overview', async () => {
    await shows(page, '[data-answer]', 'the answer isn\'t on their page'); must((await page.locator('[data-answer]').innerText()).includes(says), 'it isn\'t what their leader wrote')
    must(!await page.locator('[data-stuck]').count(), 'it still says they\'re stuck')
  }))
} }

export const jobs = { signup, joinyes, joinno, wrongpick, way }
