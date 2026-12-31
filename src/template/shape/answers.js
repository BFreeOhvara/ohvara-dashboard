import { sceneApi } from '../athenaScenes1235'
import { SAMPLE_CLIENTS } from '../data'
import { sampleDeals } from '../dealsSample1282'
import { ASKS, answerTo } from './agency.js'
import { bookOf, payDays } from './book.js'
import { said } from './said'

// P1293 — Athena answers a few things in the new version, from the same made-up facts as the pages, so "ask her instead of looking it up" can be tried.
// No AI, nothing sent. Anything else says it's a sample. Another of today's scenes in the address (?a1235=day…) still shows that one.
const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const left = asked => ({ type: 'pick', options: ASKS.filter(a => !asked.has(a)).slice(0, 4).map(name => ({ name })) })
export function answers(house) {
  if (!house) return
  const api = sceneApi('closed'), home = api.home, asked = new Set(), log = []
  let n = 0
  const add = (role, text, cards = []) => log.push({ role, text, cards, id: `nw${n++}`, at: new Date().toISOString() })
  add('athena', 'Ask me about your day, your clients, your pay or your carriers. I can also do things for you.', [left(asked)])
  api.home = async () => ({ ...await home(), messages: [...log] })
  api.say = async text => {
    await new Promise(r => setTimeout(r, 700))
    const today = day(), rows = bookOf({ clients: SAMPLE_CLIENTS, deals: sampleDeals().get().deals, said: said() }, today), hit = answerTo(text, { rows, days: payDays(rows, today), today })
    asked.add(text); add('you', text)
    if (hit) add('athena', hit[0], hit.slice(1)); else add('athena', 'This is the sample portal, so I only know a few things here. Try one of these.', [left(asked)])
    return { ok: true }
  }
}
