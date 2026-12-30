// P1248: asking Athena something and giving her an idea. Until the copy has an AI key, only the AI's own words pretend (standin.mjs): what she
// would say is written here in each job's "brain". The page, the sign-in, her code, the cards, the taps and the database are the real ones.
import { Size, addClient, boss, kept, must, no, read, shows, sleep, small, step, until, use, worker } from './kit.mjs'
import { realAI, standIn } from '../standin.mjs'

const TALKS = 10   // messages to the real AI in one run; each is about a tenth of a cent. She may spend 20 cents on one robot (lib.mjs)
const runs = new WeakMap(), CHAT = '[data-athena35="chat"]'
const flat = s => s.replace(/\s+/g, ' ').trim()

async function wake(ctx, page, brain) {
  const real = await realAI()
  if (!runs.has(ctx.run)) { runs.set(ctx.run, { real, talks: 0, broke: false }); if (!real) ctx.log("     Athena: the copy has no AI key, so the AI's own words are pretend here. Her code, the page and the database are real.") }
  if (!real) await standIn(page, 'athena', { brain })
}
const hers = (ctx, who) => read(ctx.db.from('athena_messages').select('id, text, cards').eq('agent_id', who.id).eq('role', 'athena').order('at', { ascending: false }).limit(20), "Athena's answers")
// Says one thing to her on the page and gives back her answer, once it's in the database and on the screen. With the real AI, nothing more is
// asked in a run after a broken answer: it costs money and won't get better.
async function say(ctx, page, who, text, again) {
  const c = runs.get(ctx.run), chat = page.locator(CHAT)
  if (c.real && c.broke) no('she already gave a broken answer in this run, so the robot stopped asking')
  if (c.real && ++c.talks > TALKS) no('it took more messages than a run may send, so the robot stopped')
  const before = new Set((await hers(ctx, who)).map(m => m.id))
  if (!await chat.count()) { await page.locator('[data-owl]:visible').first().click(); await chat.waitFor() }
  await chat.locator('textarea[aria-label="Message Athena"]').fill(text)
  await chat.locator('button[aria-label="Send"]').click()
  let m
  await until(page, 'she never answered', async () => { m = (await hers(ctx, who)).find(x => !before.has(x.id)); return !!m }, 70e3)
  if (/broken on my end/i.test(m.text)) {   // "try again in a minute", she says. The copy's own hiccups come out like this too, so with a pretend AI she's asked once more
    if (!c.real && !again) { ctx.log(`     Athena: "${m.text.slice(0, 120)}" Asked once more`); await sleep(20e3); return say(ctx, page, who, text, true) }
    c.broke = true; no(`"${m.text.slice(0, 120)}"${again ? ', twice' : ''}`)
  }
  await until(page, 'her answer never showed on the page', async () => !await chat.locator('[aria-label="Athena is working on it"]').count() && (!m.text || flat(await chat.innerText()).includes(flat(m.text).slice(0, 40))))
  return m
}

const athena = { area: 'athena', does: 'asks Athena what a client pays, as an agent and as a Team Leader', async run(ctx, wide) {
  const first = small(wide) ? 'Kit' : 'Lou', name = `Robot ${first}`   // a new client each time; what they pay is only in the database, never in the question
  for (const [who, ap, pays] of [[await worker(ctx), 1320, /\$110\b/], [await boss(ctx), 1560, /\$130\b/]]) {
    await addClient(ctx.run, who, { first, ap })
    await use(ctx, 'athena', who, { wide, allow: [{ fn: ['athena:say'] }], path: '/agent' }, async page => {
      await wake(ctx, page, ({ seen: [found] }) => !found ? ['look_up', { name, said: name }] : found.monthly_premium ? `${name} pays ${found.monthly_premium} a month.` : `I couldn’t find that. ${found.error || ''}`)
      await step(page, 'asked Athena what a client pays', async () => {
        const m = await say(ctx, page, who, `How much does my client ${name} pay a month?`)
        must(pays.test(m.text), `an answer without the right number: "${m.text.slice(0, 160)}"`)
      })
    })
  }
  if (runs.get(ctx.run)?.real) ctx.log(`     Athena cost ${((await read(ctx.db.from('athena_usage').select('micros').in('agent_id', ctx.run.people.map(p => p.id)), "Athena's cost")).reduce((n, u) => n + u.micros, 0) / 1e4).toFixed(2)} cents so far`)
} }

// One idea per size, so the second isn't "already on your list". says: the idea, then an answer to each question she may ask.
const IDEAS = {
  Phone: { says: ['I wish I could pin one recruit to the top of my Agents list.', 'Today I scroll through the whole list to find them.', 'It is only for me, on my own list.'], about: /pin|top/i, asks: 'How do you find that person today?',
    card: { title: 'Pin one person to the top of your Agents list', line_1: 'You pick one person and they stay at the top of your list.', line_2: 'You stop scrolling to find them.', today: 'They scroll through the whole list to find that person', first_words: 'I wish I could pin' } },
  Desk: { says: ['I need a way to print my Agents list for our Tuesday meeting.', 'I take a screenshot of it now.', 'Only me, for the meeting.'], about: /print/i, asks: 'What do you do for the meeting now?',
    card: { title: 'Print your Agents list', line_1: 'You print the whole list in one tap.', line_2: 'You stop taking screenshots for the Tuesday meeting.', today: 'They take a screenshot', first_words: 'I need a way to print' } },
}
const idea = { area: 'athena', does: "gives Athena an idea as a Team Leader, taps That's it and finds it on the list", async run(ctx, wide) {
  const who = await boss(ctx), { says, about, asks, card: words } = IDEAS[Size(wide)], card = { ...words, title: `${words.title}, no. ${Date.now() % 1e5}` }, open = '[data-card="show"][data-status="waiting"]'
  await use(ctx, 'idea', who, { wide, allow: [{ fn: ['athena:say', 'athena:tap'] }], path: '/agent' }, async page => {
    await wake(ctx, page, ({ asked, seen: [done] }) => done ? (done.error ? `That didn’t go on a card. ${done.error}` : 'Here’s what I have.') : asked.includes(says[0]) ? asks : ['idea_save', card])
    const box = page.locator(CHAT).locator(open).last()
    await step(page, 'told Athena an idea', async () => {
      let m
      for (const line of says) { m = await say(ctx, page, who, line); if (m.cards?.some(c => c.type === 'show')) break }   // two questions at most
      must(m.cards?.some(c => c.type === 'show'), `two answers later there was still nothing to say yes to: "${m.text.slice(0, 160)}"`)
      await until(page, 'the card with the idea never showed', () => box.locator('[data-yes]').isVisible())
      const said = await box.locator('h3, p').allInnerTexts()
      must(said.length >= 2 && said.length <= 3 && about.test(said.join(' ')), `she didn't read it back in two or three lines: "${said.join(' / ').slice(0, 200)}"`)
      must(/That.s it/.test(await box.locator('[data-yes]').innerText()), 'the button doesn\'t say "That\'s it"')
      must(!(await ideasOf(ctx, who)).some(i => about.test(i.title)), 'the idea was already saved, before anyone tapped That\'s it')
    })
    const saved = await step(page, 'tapped That\'s it on an idea', async () => {
      const told = async () => (await page.locator(CHAT).innerText()).split('It’s on the list').length, before = await told()
      await box.locator('[data-yes]').click()
      await until(page, 'she never said it\'s on the list', async () => await told() > before)
      const i = await kept('the idea', async () => (await ideasOf(ctx, who)).find(i => about.test(i.title)), i => i.status === 'new', page)
      must(i.words.some(w => w.by === 'them' && w.text === says[0]), 'the idea was saved without what the leader said')
      return i
    })
    await step(page, 'opened "Your team\'s ideas" after giving one', async () => {
      await page.locator('button[aria-label="Your team’s ideas"]').click()
      await until(page, 'the idea isn\'t under "Your team\'s ideas"', async () => (await page.locator(`[data-athena35="ideas"] [data-idea="${saved.id}"]`).innerText()).includes(saved.title))
    })
  })
} }
const ideasOf = async (ctx, who) => (await read(ctx.db.from('idea_people').select('words, ideas(id, title, status)').eq('agent_id', who.id), 'ideas')).map(p => ({ ...p.ideas, words: p.words }))

// P1229: what her notes don't have goes to the bot that knows the agency, and its answer comes back in the same chat with its page. The robot plays
// that bot, with the two calls its door makes. An admin then finds it on "What Eterna Watcher knows". Everything it added is taken off again.
const COLOR = ['copper', 'velvet', 'granite', 'walnut', 'saffron', 'cobalt'], BEAST = ['otter', 'heron', 'badger', 'lantern', 'anchor', 'pebble'], any = l => l[Math.floor(Math.random() * l.length)]
const bot = { area: 'athena', does: 'asks Athena something her notes don\'t have, gets the bot\'s answer in the chat, and finds it as an admin', async run(ctx, wide) {
  const who = await boss(ctx), admin = await ctx.fresh('admin'), thing = `${any(COLOR)} ${any(BEAST)}`, q = `Where does a leader find the ${thing} form?`, src = `Robot ${thing} page`, call = (fn, a) => read(ctx.db.rpc(fn, a), "the bot's side")
  const wipe = () => ctx.sql(`delete from handbook_live where question = '${q}'; delete from handbook_sections where source = '${src}'; delete from handbook_changes where doc = '${src}'; delete from handbook_questions where question = '${q}'`)
  await wipe()
  try {
    await use(ctx, 'bot', who, { wide, allow: [{ fn: ['athena:say'] }], path: '/agent' }, async page => {
      await wake(ctx, page, ({ seen: [looked, sent] }) => !looked ? ['handbook_look', { titles: [], words: `the ${thing} form` }] : !sent ? ['handbook_ask', { question: q }] : sent.say_exactly || `That didn’t go out. ${sent.error || ''}`)
      await step(page, 'asked Athena something her notes don\'t have', async () => {
        const m = await say(ctx, page, who, `where do i find the ${thing} form`); must(/^Good question\. I’m (checking|asking)/.test(m.text), `she didn't say she's asking: "${m.text.slice(0, 160)}"`)
      })
      await step(page, 'got the answer the bot sent', async () => {
        const mine = (await call('handbook_todo', { p_door: ctx.team })).questions.find(x => x.question === q); must(mine, 'the question never got to the bot\'s list')
        const r = await call('handbook_answer', { p_door: ctx.team, p_id: mine.id, p: { found: true, answer: `It’s under Forms, the ${thing} one.`, words: `Forms: ${thing}`, page: src, updated: 'Dec 15, 2026', dated: '2026-12-15', leaders: true, note: { title: `The ${thing} form`, topic: 'Forms', body: `It’s under Forms, the ${thing} one.` } } })
        must(r.told === 1, `the answer went to ${r.told} people, not to the one who asked`)
        await until(page, 'the answer never showed in the chat by itself', async () => { const t = flat(await page.locator(CHAT).innerText()); return t.includes(`under Forms, the ${thing} one`) && t.includes(`${src}, updated Dec 15`) }, 40e3)
      })
    })
    await use(ctx, 'bot', admin, { wide, path: '/admin/agents?tab=tracker&handbook=1' }, async page => step(page, 'looked at What Eterna Watcher knows', async () => {
      await shows(page, '[data-handbook-facts]', 'how much it has read isn\'t there'); await page.locator('[data-handbook-notes]').click(); await page.locator('[data-handbook-admin] input[type=search]').fill(thing)
      await until(page, 'the new note isn\'t there, or without its page', async () => /under Forms[\s\S]*updated Dec 15/.test(await page.locator('[data-handbook-admin]').innerText())); await shows(page, '[data-handbook-undo]', 'there\'s no Undo on a note the bot added')
    }))
  } finally { await wipe() }
} }

export const jobs = { athena, idea, bot }
