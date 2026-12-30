// P1235 — scripted chats for pictures and the look check on the sample portal (?a1235=<scene>). Nothing is sent, saved or
// asked of an AI. Real people get their own (hooks/athenaReal1235.js).
import { scenes38, TEAM_IDEAS } from './athenaScenes1238'

let n = 0
const you = text => ({ role: 'you', text, cards: [] })
const her = (text, ...cards) => ({ role: 'athena', text, cards })
const done = (who, what, x = {}) => ({ type: 'done', action_id: `s${++n}`, who, what, ...x })
const show = (title, rows, yes, x = {}) => ({ type: 'show', action_id: `s${++n}`, title, rows, yes, ...x })
const which = (...rows) => ({ type: 'which', rows: rows.map(([name, sub], i) => ({ ref: `lead:${i}`, name, sub })) })
const go = (...labels) => ({ type: 'go', links: labels.map(label => ({ to: `p-${label.toLowerCase()}`, label })) })
const campaign = show('Start this campaign?', [['List', 'October vendor list'], ['Who', '204 of 216 people'], ['Left out', '5 on our do-not-call list, 4 bad or missing numbers, 3 states you’re not licensed in'], ['How', 'Texts only'], ['First text', 'The words above, at 9 AM where each person lives'], ['Cost', 'Covered by your weekly plan. Your card gets a $1 check that’s released right away']], 'Start it', { words: 'Hi [their first name], it’s Dana. You asked about covering your mortgage a while back. Still want to look at it? Reply STOP to opt out.' })
const SCENES = {
  closed: [],
  empty: [],
  first: [you('who should I call first?'), her('Harold Nguyen. That’s a live transfer ringing right now.\nThen Denise Carter, who texted 4 minutes ago asking what it would cost.'), you('ok note on denise, wants the price up front'), her('Which Denise?', which(['Denise Carter', 'Hot lead · TX'], ['Denise Walker', 'Follow up · TX'])), you('Denise Carter'), her('Done.', done('Denise Carter', 'note added, “Wants the price up front”'))],
  text: [you('text him im running 10 late'), her('Here’s one for Mark. It opens in your own Messages and you press send.', { type: 'show', local: 'sms', to: '+15125550104', title: 'Text Mark Daniels', words: 'Hi Mark, it’s Dana. I’m running about 10 minutes late for our call. Talk to you shortly.', rows: [['To', 'Mark Daniels, number on file'], ['From', 'Your own Messages. You press send']], yes: 'Open in Messages' })],
  book: [you('book lena tmrw at 2'), her('You’re free then. Check it and tap Book it.', show('Book Lena Fox', [['When', 'Tue, Nov 3 · 2:00 PM, your time'], ['For them', 'Tue, Nov 3 · 3:00 PM in GA'], ['They get', 'Our usual booking texts']], 'Book it'))],
  campaign: [you('start texting the list i just uploaded'), her('That’s “October vendor list”. Here’s exactly what goes out.', campaign)],
  day: [you('whats my day look like'), her('Two calls left. Gloria Santos at 3:30, a review call by our team. Robert Chen at 4:30, an appointment.\nEllen Park still needs a result from you.'), you('ya ellen sold'), her('Nice. What’s the yearly premium?'), you('1,140 with americo'), her('Check it and tap Save the sale.', show('Mark Ellen Park Sold', [['Yearly premium', '$1,140'], ['Carrier', 'Americo'], ['After that', 'It’s final, and it counts on your numbers']], 'Save the sale'))],
  no: [you('refund my last charge'), her('I can’t touch payments. Your charges are on Billing.', go('Billing')), you('how is everyone else on the team doing'), her('That’s something your leader can see. I can tell you your own numbers.'), you('delete all my old leads'), her('I can’t delete leads.', go('Leads'))],
  states: [you('no show for ellen'), her('Check it and tap Save it.', { ...show('Mark Ellen Park No show', [['Missed', 'Mon, Nov 2 · 11:00 AM'], ['Undo', 'For 15 minutes']], 'Save it'), was: 'done' }), her('', { ...show('Book Lena Fox', [['When', 'Tue, Nov 3 · 2:00 PM, your time']], 'Book it'), was: 'stale' }), her('', { ...done('Mark Daniels', 'note added, “Call after 5”'), was: 'undone' })],
  talk: [], todos: [], settings: [], capped: [you('who’s next'), her('Denise Carter, hot since this morning.')],
}
Object.assign(SCENES, scenes38({ you, her, show, done, go }))   // P1238: ideas
// P1229: her team's agency (made up), a leader's correction, and the thumb under each answer
SCENES['h-talk'] = [you('what do i need to get an office'), her('You mean an office Harborline helps pay for. You need 8 agents and a signed lease, and they pay half the rent. You have 5 agents selling right now, so it’s people first. Who’s closest to being ready?', { type: 'book', from: [{ page: 'Office guide', date: '2026-10-01', link: 'https://example.com/office' }] }), you('that changed, its 6 agents now'), her('Check it and tap Save it.', show('Change: Opening a paid office', [['Now', 'You need 8 agents and a signed lease.'], ['New', 'You need 6 agents and a signed lease.']], 'Save it', { then: 'Saved. That’s what I’ll say from now on.' }))]
SCENES['h-ask'] = [you('do i need a new background check to add florida'), her('Good question. I’m checking with Harborline, give me a few minutes.'), her('You asked: “Do I need a new background check to add Florida?” No. You only need a new one when your last one is over a year old.', { type: 'book', from: [{ page: 'State guide', date: '2026-12-15', link: 'https://example.com/states' }, { page: 'Onboarding FAQ', read: '2026-12-29' }] })]
const TODOS = [{ id: 't1', text: 'Send Walter the claim form', due: '2026-11-03' }, { id: 't2', text: 'Ask Robert for the policy number', due: '2026-11-04T15:00', remind: true }, { id: 't3', text: 'Call Americo about Gloria', done: true }]
let kept = null // stays while they move between pages, until a reload
export const sceneName = () => { try { const k = new URLSearchParams(window.location.search).get('a1235'); if (Object.hasOwn(SCENES, k)) kept = k } catch { /* no window */ } return kept }
const made = {}
export const sceneApi = k => (made[k] ||= (() => {
  const messages = SCENES[k].map((m, i) => ({ ...m, id: `m${i}`, at: `2026-11-02T20:0${i}:00Z` })); const todos = TODOS.map(t => ({ ...t })); const ideas = TEAM_IDEAS.map(i => ({ ...i })); const thumbs = new Set()
  const actions = Object.fromEntries(messages.flatMap(m => m.cards).filter(c => c.action_id).map(c => [c.action_id, { status: c.was || (c.type === 'done' ? 'done' : 'waiting'), undo: c.type === 'done' || c.was === 'done' }]))
  const add = m => messages.push({ ...m, id: `m${messages.length}`, at: new Date().toISOString() }); const ok = async () => ({ ok: true })
  return {
    scene: { view: { todos: 'todos', settings: 'settings', 'i-list': 'ideas' }[k] || 'chat', talk: k === 'talk', open: k !== 'closed' && k !== 'i-bell', lines: [{ you: true, text: 'What’s my day look like?' }, { you: false, text: 'Two calls left. Gloria Santos at three thirty, then Robert Chen at four thirty.' }] },
    home: async () => ({ on: true, tz: 'America/Chicago', voice_ok: true, voice_on: true, capped: k === 'capped', messages: [...messages], actions: { ...actions }, todos: [...todos], ideas: k.startsWith('i-') ? ideas.map(i => ({ ...i })) : undefined, thumbs: k.startsWith('h-') ? [...thumbs] : undefined }),
    thumb: async (id, on) => { if (on) thumbs.add(id); else thumbs.delete(id) },
    say: async text => { await new Promise(r => setTimeout(r, 900)); add(you(text)); add(her('This is the sample portal, so I can’t look anything up here.')); return { ok: true } },
    tap: async (id, yes) => { actions[id] = { status: yes ? 'done' : 'no', undo: false }; const c = messages.flatMap(m => m.cards).find(x => x.action_id === id); if (yes && c?.then) add(her(c.then)); return { ok: true } }, undo: async id => { actions[id] = { status: 'undone' }; return { ok: true } },
    todoAdd: async text => { todos.unshift({ id: `t${todos.length + 1}`, text }) }, todoDone: async (id, on) => { todos.find(t => t.id === id).done = on }, todoDrop: async id => { todos.splice(todos.findIndex(t => t.id === id), 1) },
    ideaWant: async (id, on) => { const i = ideas.find(x => x.id === id); i.me = on; i.wants += on ? 1 : -1 },
    voiceSet: ok, talk: ok, hangUp: ok, teamTap: ok, teamUndo: ok,
  }
})())
