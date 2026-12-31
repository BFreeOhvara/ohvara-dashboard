// athena — P1235: what she can do. The AI only fills in the blanks; desk.js decides who is meant and cards.js what a tap does.
// Three kinds, as Brayden approved them: looks things up, does it now with Undo, or shows a card first. What she never does
// (payments, deleting, passwords, sign-in, opt-outs, signing, another agent's things) has no tool at all: she opens the page.
import { pin, plain, wall, whenWord, dayWord, timeWord, calendarOf, sub, norm, isOut, opted, nextUp } from './desk.js'
import { dialer, bills, results, weeks, campaign, pay, teamPay, agentPay } from './figures.js'
import { cantReach } from './say.js'
import { show, SERVICE } from './cards.js'
import { agentStatus } from './portal.js'
import { IDEA_TOOLS, ideaRun } from './ideas.js'
import { handbookTools, handbookRun } from './handbook.js'
import { privateNumber, soundsLikeHealth } from '../_shared/callSheetGuard1241.js'
import { TOOLS as TRACKER, RETENTION, runTool as runTracker } from '../_shared/athenaTools1224.js'
import { retentionFacts } from '../_shared/retention1270.js'

const str = description => ({ type: 'string', description })
const pickOf = (list, description) => ({ type: 'string', enum: list, description })
// may: blanks she can leave out. A missing word is '', a missing list is []; a missing yes/no stays missing, and the card asks.
const obj = (properties, may = []) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties).filter(k => !may.includes(k)) })
const NAME = str('The person’s full name, exactly as a tool or the page gave it. "" if you don’t know it')
const SAID = str('Only the word(s) for that person from this message, never the whole sentence, copied exactly ("denise", "him", "the texas guys"), or "" if they typed none')
const WHO = { name: NAME, said: SAID }
const AT = 'YYYY-MM-DDTHH:MM on their own clock'

// Where she can take them: the same pages, tabs and actions the portal's search finds (src/template/findIndex.js; tested).
export const PAGES = {
  'p-overview': 'Overview', 'p-leads': 'Leads', 'p-leads-hot': 'Hot leads & live transfers', 'p-dialer': 'Dialer', 'p-texts': 'Text campaigns', 'p-clients': 'Clients', 'p-clients-needs_attention': 'Clients that need attention',
  'p-pay': 'Pay', 'p-calendar': 'Calendar', 'p-activity': 'Activity', 'p-billing': 'Billing', 'p-messages': 'Messages', 'p-settings': 'Settings', 'p-set-profile': 'Settings, Profile', 'p-set-alerts': 'Settings, Notifications', 'p-set-calls': 'Settings, Booking hours', 'p-set-look': 'Settings, Appearance',
  'a-import': 'Import leads', 'a-addlead': 'Add a lead', 'a-submit': 'Submit a policy', 'a-password': 'Change password', 'a-help': 'Help and support', 'p-team': 'Team', 'p-team-board': 'Team leaderboard', 'p-team-retention': 'Retention',
}
const STATUS = ['hot', 'live', 'needs_result', 'booked', 'no_show', 'follow', 'team', 'not_interested', 'sold', 'closed', 'client', 'needs_attention', 'opted_out', 'any']

export const TOOLS = [
  { name: 'find_people', description: 'List their leads and clients by status, state or day. Use it for "who", "how many", "the texas ones", "everyone booked tomorrow".', input_schema: obj({ status: pickOf(STATUS, 'follow = Follow up. team = our team is still calling them. client = every client. opted_out = asked not to be contacted. any = no filter'), state: str('Two-letter state, or ""'), day: str('YYYY-MM-DD: only people with something on the calendar that day, or ""') }) },
  { name: 'look_up', description: 'Everything on file about one lead or client: status, appointment, details, notes, texts and calls. Use it before you answer a question about one person, or say why they have the status or need attention. You can look up anyone find_people or the page gave you by their full name.', input_schema: obj(WHO) },
  { name: 'numbers', description: 'Their own numbers. campaigns: each list, how it is doing, who was left out. dialer: minutes and texts used and left, ready to call, plan. sales: sales and yearly premium. results: Fresh leads and spend, last 7 and 30 days. bills: what they pay and when. weeks: texts, replies, calls and bookings week by week. settings: booking hours, blocked days, live transfers, notifications.', input_schema: obj({ about: pickOf(['campaigns', 'dialer', 'sales', 'results', 'bills', 'weeks', 'settings'], 'Which') }) },
  { name: 'open_page', description: 'Take them to a page. now = it opens: when they ask to go there, or ask for something only they can do themselves (payments, deleting, passwords, signing). link = leave them where they are and put a link to it under your answer. You can’t see what is on a page, so never say what to tap there.', input_schema: obj({ page: pickOf(['person', ...Object.keys(PAGES)], `person = that lead’s or client’s page. ${Object.entries(PAGES).map(([k, v]) => `${k} = ${v}`).join(', ')}`), how: pickOf(['now', 'link'], 'now or link'), ...WHO }, ['name', 'said']) },
  { name: 'add_note', description: 'Save a note on one lead or client. Saves at once, with Undo.', input_schema: obj({ ...WHO, note: str('The note, in their words, short') }) },
  { name: 'todo', description: 'Their own to-do list. Only when they ask for a to-do or to be reminded, or say one is done.', input_schema: obj({ do: pickOf(['add', 'done'], 'add or done'), text: str('What to do, short, or the words of the to-do that is done'), due: str(`YYYY-MM-DD or ${AT}, or ""`), remind: { type: 'boolean', description: 'true if they asked to be reminded' } }, ['due', 'remind']) },
  { name: 'preference', description: 'Turn one kind of notification on or off, or switch between light and dark.', input_schema: obj({ what: pickOf(['light', 'dark', 'notification'], 'Which'), kind: str('notification: the words for the kind ("new bookings", "missed transfers"). Else ""'), on: { type: 'boolean', description: 'notification: on or off' } }, ['kind', 'on']) },
  { name: 'draft_message', description: 'Write a text or email to one lead, client or teammate. It opens in the person’s own Messages or Mail and they press send. You never send it.', input_schema: obj({ ...WHO, by: pickOf(['text', 'email'], 'text or email'), subject: str('Email only, or ""'), words: str('The message in their voice, short and friendly. No made-up facts, prices or promises') }) },
  { name: 'book', description: 'Show a card to book a call with a Follow up lead or a client.', input_schema: obj({ ...WHO, at: str(AT), label: str('Client calls only: what it’s for, or ""') }) },
  { name: 'free_up', description: 'Show a card to move or cancel a lead’s booked appointment. The lead gets a text with a link to pick a new time: nobody else can pick the new time for them.', input_schema: obj(WHO) },
  { name: 'mark_result', description: 'Show a card to mark how a call went.', input_schema: obj({ ...WHO, result: pickOf(['sold', 'follow_up', 'not_interested', 'no_show', 'no_answer'], 'no_answer is for hot leads only'), premium: str('sold: the yearly premium in dollars as they said it, or "". If they gave a monthly number, times 12'), carrier: str('sold: the carrier, or ""'), at: str(`follow_up: YYYY-MM-DD or ${AT}, or ""`), reason: str('not_interested: the reason, or ""') }) },
  { name: 'campaign', description: 'Show a card to start a campaign from a list they uploaded, switch it between calls and texts, or merge one into another.', input_schema: obj({ do: pickOf(['start', 'mode', 'merge'], 'Which'), list: str('The campaign’s name, or "" if they have only one'), mode: pickOf(['texts', 'dialer', 'both', ''], 'mode only: dialer = calls'), into: str('merge only: the campaign that stays') }, ['mode', 'into']) },
  { name: 'start_calling', description: 'Show a card to start a Dialer session. It rings their cell.', input_schema: obj({}) },
  { name: 'schedule', description: 'Show a card to change their booking hours, block a day, or turn live transfers on or off.', input_schema: obj({ do: pickOf(['hours', 'block_day', 'live_transfers'], 'Which'), day: str('block_day: YYYY-MM-DD'),
    days: { type: 'array', description: 'hours: only the days that change', items: obj({ day: { type: 'integer', description: '1 Monday to 7 Sunday' }, open: { type: 'boolean', description: 'false = closed that day' }, start: str('HH:MM, 24-hour'), end: str('HH:MM, 24-hour') }, ['start', 'end']) },
    on: { type: 'boolean', description: 'live_transfers: on or off' }, minutes: { type: 'integer', description: 'live_transfers off: how long for, or 0' } }, ['day', 'days', 'on', 'minutes']) },
  { name: 'ask_team', description: 'Show a card to ask Ohvara’s team to do something for a client, or to message Ohvara’s support.', input_schema: obj({ to: pickOf(['client_service', 'support'], 'Which'), ...WHO, kind: pickOf([...Object.keys(SERVICE), ''], 'client_service only'), text: str('The details or the message, in their words'), best_time: pickOf(['morning', 'afternoon', 'evening', ''], 'client_service: the best time to reach the client') }, ['name', 'said', 'kind', 'best_time']) },
]
const INVITE = { name: 'invite_agent', description: 'Show a card to invite an agent to their team by email.', input_schema: obj({ email: str('The email address they typed') }) }
// P1241: the call sheet. It has no blank for health, height, weight, tobacco, medicines or the doctor: those are typed on the
// sheet, which only the agent can open, and never pass through her.
export const SHEET = { name: 'call_sheet', description: 'Fill in the call sheet, the form they fill in while they are on the phone with somebody: the one on their screen, or a new one if none is. Use it when a sheet is open and they tell you about the caller, or when they ask for a call sheet. Give only what they said, leave the rest out. Saves at once, with Undo. There is no blank for health, height, weight, tobacco, medicines or doctor: tell them to type those on the sheet. Never take a Social Security, driver’s license or bank number: say to ask for it inside the carrier’s app. It also takes why they called, the old policy being replaced, and how the call ended. The ending only waits on the sheet: tell them to tap Check and save there. A sale is marked with Sold on the sheet, never here.',
  input_schema: obj({ name: str('The caller’s name, or ""'), phone: str('10 digits, or ""'), email: str('or ""'), address: str('Street address, or ""'), city: str('or ""'), state: str('Two letters, or ""'), zip: str('or ""'), dob: str('Birth date, YYYY-MM-DD, or ""'), birth_place: str('or ""'), job: str('or ""'), income: str('In their words, or ""'), budget: str('A month, or ""'), draft_day: str('Day of the month, 1 to 31, or ""'),
    ben_name: str('Beneficiary’s name, or ""'), ben_rel: str('How the beneficiary is related, or ""'), ben_dob: str('Beneficiary’s birth date, YYYY-MM-DD, or ""'), lead_type: pickOf(['mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life', ''], 'or ""'), source: pickOf(['facebook', 'google', 'bought', 'mail', 'tv', 'referral', 'own', 'other', ''], 'Where the lead came from. own = their own list. Or ""'),
    call_for: pickOf(['cash_out', 'surrender', 'new_quote', 'beneficiary', 'death_claim', 'payment', 'cancel', 'questions', 'other', ''], 'Why they called. beneficiary = change it. payment = a payment problem. Or ""'), replacing: pickOf(['yes', 'no', ''], 'Is an old policy being replaced? Or ""'), old_carrier: str('The old policy’s carrier, or ""'), old_number: str('The old policy’s number, or ""'), old_plan: pickOf(['cancel', 'keep', 'undecided', ''], 'What happens to the old policy, or ""'), effective: str('When the new policy starts, YYYY-MM-DD, or ""'),
    ended: pickOf(['no', 'helped', 'think', 'spouse', 'price', 'compare', 'covered', 'busy', 'call_dropped', 'no_fit', 'other', ''], 'Only once the call is over without a sale. no = not interested. helped = got their answer. spouse = talk it over first. busy = bad time. Or ""'), back: str('The day to call them back, YYYY-MM-DD, or ""') },
    ['name', 'phone', 'email', 'address', 'city', 'state', 'zip', 'dob', 'birth_place', 'job', 'income', 'budget', 'draft_day', 'ben_name', 'ben_rel', 'ben_dob', 'lead_type', 'source', 'call_for', 'replacing', 'old_carrier', 'old_number', 'old_plan', 'effective', 'ended', 'back']) }
const DEAL_PRODUCTS = ['Term life', 'Whole life', 'Final expense', 'IUL', 'Mortgage protection', 'Annuity', 'Other']
// P1282: a sale they closed. She only fills in the form; they check it and tap Submit. It never holds health, a birth date, a Social Security or bank number.
export const DEAL = { name: 'submit_deal', description: 'Fill in the Submit a deal form for a sale they closed, any sale: a lead, a client or somebody new. A button under your answer opens the form with what you filled in; they check it and submit it there. Nothing is sent or saved until they do, so never say the deal is in. Use it whenever they say they sold somebody or closed a deal. Give only what they said and leave the rest out: the form asks for what is missing.',
  input_schema: obj({ first: str('First name, or ""'), last: str('Last name, or ""'), phone: str('10 digits, or ""'), ap: str('The yearly premium in dollars, digits only. If they gave a monthly number, times 12. Or ""'), carrier: str('The carrier, or ""'), product: str('The product as they said it, or ""'), approved: pickOf(['yes', 'waiting', ''], 'yes = the carrier approved it. waiting = not yet. "" if they didn’t say'), draft: str('First draft date, YYYY-MM-DD, or ""'), old: pickOf(['yes', 'no', ''], 'yes = they have an old policy to cancel. no = they don’t. "" if they didn’t say'), old_carrier: str('yes: who the old policy is with, or ""') }, ['first', 'last', 'phone', 'ap', 'carrier', 'product', 'approved', 'draft', 'old', 'old_carrier']) }
const ON_SHEET = { name: 'name', phone: 'phone', email: 'email', address: 'address', city: 'city', state: 'state', zip: 'ZIP', dob: 'birth date', birth_place: 'birth place', job: 'job', income: 'income', budget: 'budget', draft_day: 'draft day', ben_name: 'beneficiary', ben_rel: 'beneficiary relationship', ben_dob: 'beneficiary birth date', lead_type: 'lead type', source: 'lead source', call_for: 'reason for the call', replacing: 'replacing an old policy', old_carrier: 'old carrier', old_number: 'old policy number', old_plan: 'what happens to the old policy', effective: 'effective date', ended: 'how it ended', back: 'call back day' }
// Team Leaders also get the Tracker's own tools, as they are today (saves with Undo, big changes wait for a tap).
const TRACK = ['update_person', 'add_person', 'look_up', 'remove_person', 'change_rule']
// P1270: Retention. A leader reads their team's, an agent only their own; the database decides which. Where it isn't on she has no tool or page for it.
const KEEPS = { team: RETENTION, own: { ...RETENTION, description: 'How many of their own policies stay on: what’s about to fall off, what fell off and was saved this month, persistency at 30 days and 3 months, and rapid chargebacks. Only theirs, never anybody else’s.' } }
// P1286: Team on the Pay page, for a Team Leader. The database says who, for the person asking, every time it's asked.
export const TEAM_PAY = { name: 'team_pay', description: 'What the agents on the team they lead make, the same as Team on the Pay page: comp level, submitted, expected and paid. With a name: that agent’s own page, every deal with its product, the math, where it stands and why one has no number. Without: everybody, one line each, for “who submitted most”, “who’s at 90”, “how is the team doing on pay”. An agent in Eterna without an Ohvara account is in it too. Only reads.',
  input_schema: obj({ name: str('The agent’s full name, or "" for everybody'), said: str('The word or words they typed for that agent, copied exactly, or ""'), month: str('YYYY-MM, or "" for this month') }, ['name', 'said', 'month']) }
// P1243: the Pay page is only for some teams. Without it, neither tool knows the word.
const forPay = (f, t) => {
  const hide = [...(f.pay ? [] : ['p-pay']), ...(f.retention === 'team' ? [] : ['p-team-retention'])]
  if (t.name === 'open_page') return !hide.length ? t : { ...t, input_schema: { ...t.input_schema, properties: { ...t.input_schema.properties, page: { ...t.input_schema.properties.page, enum: t.input_schema.properties.page.enum.filter(k => !hide.includes(k)) } } } }
  if (t.name !== 'numbers' || !f.pay) return t
  return { ...t, description: `${t.description} pay: what their own deals should pay and when, what was paid, their comp level, their balance and reserve at Eterna, and why a deal has no number.`, input_schema: { ...t.input_schema, properties: { about: { ...t.input_schema.properties.about, enum: [...t.input_schema.properties.about.enum, 'pay'] } } } }
}
// P1288: an account that only looks (profiles.ghost) has the tools that read, and its own light or dark and alerts. The rest answers with one sentence.
export const LOOK_ONLY = 'This is real information, so nothing is saved from here.'
export const LOOKS = ['find_people', 'look_up', 'numbers', 'open_page', 'preference', 'handbook_look', 'work_out', 'comp_grid', 'my_eterna', 'team_now', 'retention', 'tracker_look_up', 'team_pay']
export const toolsFor = f => (f.ghost ? everyTool(f).filter(t => LOOKS.includes(t.name)) : everyTool(f))
const everyTool = f => [...TOOLS.map(t => forPay(f, t)), ...(f.pay && f.team ? [TEAM_PAY] : []), ...(f.sheets ? [SHEET] : []), ...(f.deals ? [DEAL] : []), ...(f.team ? [INVITE] : []), ...(f.team?.tracker ? TRACKER.filter(t => TRACK.includes(t.name)).map(t => ({ ...t, name: `tracker_${t.name}` })) : []), ...(f.ideas ? IDEA_TOOLS : []), ...handbookTools(f), ...(f.retention ? [KEEPS[f.retention]] : [])]
// The AI company also holds her to the exact blanks ("strict"), but only for a small total: a Team Leader's full list was too
// big and every message failed (Dec 23). So it is these four, the same for everyone, whatever else she can do: a new tool
// never adds to it. Every tool, these too, is checked again by fit() before anything runs.
export const STRICT = ['add_note', 'draft_message', 'book', 'mark_result']
export const sent = f => toolsFor(f).map(t => (STRICT.includes(t.name) ? { ...t, strict: true } : t))
// While talking: she reads, notes, and puts cards on the screen. The tap is always on the screen.
export const isShow = n => ['book', 'free_up', 'mark_result', 'campaign', 'start_calling', 'schedule', 'ask_team', 'invite_agent', 'idea_save', 'handbook_change'].includes(n)

const no = error => ({ error })
// What she filled in, held against the tool's own blanks: every word, choice, number and yes/no is the kind it should be, nothing
// needed is missing, nothing extra gets through. → { x } or { bad }. A blank that may be "" can be left out; who it's about can't.
export function fit(s, v, at = '') {
  const bad = why => ({ bad: `“${at}” ${why}` })
  if ((s.type === 'object' || s.type === 'array') && typeof v === 'string') try { v = JSON.parse(v) } catch { return bad('can’t be read') }
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return bad('can’t be read')
    const x = {}
    for (const [k, p] of Object.entries(s.properties)) {
      const here = at ? `${at}.${k}` : k
      if (v[k] == null) {
        const may = !s.required.includes(k) || (p.type === 'string' && k !== 'said' && k !== 'name' && (p.enum ? p.enum.includes('') : /""/.test(p.description || '')))
        if (!may) return { bad: `“${here}” is missing` }
        if (p.type === 'string') x[k] = ''; else if (p.type === 'array') x[k] = []
        continue
      }
      const r = fit(p, v[k], here); if (r.bad) return r; x[k] = r.x
    }
    return { x }
  }
  if (s.type === 'array') { if (!Array.isArray(v) || v.length > 20) return bad('has to be a list of 20 at most'); const l = v.map((i, n) => fit(s.items, i, `${at}.${n + 1}`)); return l.find(r => r.bad) || { x: l.map(r => r.x) } }
  if (s.type === 'boolean') { const b = typeof v === 'boolean' ? v : { true: true, false: false }[String(v).toLowerCase()]; return typeof b === 'boolean' ? { x: b } : bad('has to be true or false') }
  if (s.type === 'integer') { const n = typeof v === 'number' ? v : /^-?\d+$/.test(String(v).trim()) ? Number(v) : NaN; return Number.isInteger(n) ? { x: n } : bad('has to be a whole number') }
  if (typeof v !== 'string' && typeof v !== 'number') return bad('has to be words')
  const t = String(v); if (t.length > 4000) return bad('is too long')
  if (!s.enum) return { x: t }
  const hit = s.enum.find(e => e.toLowerCase() === t.trim().toLowerCase()); return hit === undefined ? bad(`has to be one of: ${s.enum.filter(Boolean).join(', ')}`) : { x: hit }
}
// Did anyone in this chat say a day or a time? A booking is never made at a time she thought of herself.
const saidWhen = desk => [desk.text, ...desk.history.slice(-4).map(m => m.text)].some(t => /\d|\b(mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat|sun)(day|sday|nesday|rsday|urday)?s?\b|\b(today|tonight|tom+or+ow|tomm?or?r?o?w?|tmrw?|tmw|2moro|noon|midnight|morning|afternoon|evening|week|month|hour|half|quarter|now|same time|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(t || ''))
const WHEN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/
const ampm = t => (/^24/.test(t) ? 'midnight' : timeWord(`2000-01-01T${String(t).slice(0, 5)}`))
// Someone who opted out: closed that way, or their number is on the opt-out list. Nothing that reaches them is drafted, booked,
// asked of our team or put on a to-do, and her answer about it is written by the code (say.js).
export async function out(desk, p) { if (!isOut(p) && p.phone && p.kind !== 'team') p.out = !!await desk.admin('sms_blocked', { p_phone: p.phone }); return isOut(p) }
const outNo = (desk, p) => { (desk.outAsked ||= new Set()).add(p); const x = nextUp(desk)[0]; return no(`${p.name} asked not to be contacted. That covers every way of reaching them, from anyone. Say so, suggest no other way, and offer the next lead to call${x ? `: ${x.name}, ${x.why}` : ''}.`) }
const findFirst = (desk, text) => { const t = ` ${norm(text)} `; return opted(desk).find(p => { const f = norm(p.name).split(' ')[0]; return f && t.includes(` ${f} `) && desk.people.filter(q => norm(q.name).split(' ')[0] === f).length === 1 }) }
const local = (desk, iso) => (iso ? whenWord(wall(iso, desk.f.tz)) : undefined)

async function about(desk, p) {
  const L = p.L; const C = p.C; const f = desk.f; const stop = await out(desk, p)
  const res = { name: p.name, status: isOut(p) ? 'Opted out, don’t contact' : p.status, ...(stop ? { do_not_contact: 'They asked not to be contacted, by anyone, in any way. Suggest no way to reach them' } : {}), state: p.state, phone_on_file: !!p.phone }
  if (p.kind === 'team') return { ...res, note: f.team?.tracker ? 'Use tracker_look_up for how they are doing.' : 'Their numbers are on the Team page.' }
  if (p.hot) Object.assign(res, { replied: plain(p.hot.reply, 400), replied_at: local(desk, p.hot.hot_at), last_called: local(desk, p.hot.called_at), booking_link_sent: local(desk, p.hot.link_sent_at) })
  if (L) Object.assign(res, { what_that_means: stop || p.hot || p.kind === 'client' ? undefined : agentStatus(p.key).explain, needs_a_result: p.needs || undefined, appointment: L.apptAt && L.stage !== 'calling' ? whenWord(L.apptAt) : undefined, follow_up: L.followAt ? whenWord(L.followAt) : undefined, came_in: L.created || undefined, age: plain(L.age_band, 20), mortgage: plain(L.mortgage_balance_band, 40), smoker: L.smoker || undefined, best_time: plain(L.best_time, 60), wants: plain(L.wants, 200), looked_into: plain(L.product, 60), why_closed: plain(L.reason, 200), our_team_called: L.tries || undefined, last_text_from_them: L.reply ? `${plain(L.reply.text, 400)} (${whenWord(L.reply.at)})` : undefined })
  if (C) Object.assign(res, { carrier: plain(C.carrier_name, 60), product: plain(C.product_name, 80), monthly_premium: C.monthly_premium ? `$${C.monthly_premium}` : undefined, yearly_premium: C.annual_premium ? `$${C.annual_premium}` : undefined, draft_day: C.draft_day || undefined, policy_sent_in: C.submitted, why_and_what_is_next: plain(C.note, 200), open_requests: f.status?.find(s => s.policy_id === p.policyId)?.open_requests || undefined })
  const cal = calendarOf(desk, wall(desk.now, f.tz).slice(0, 10), '9999-12-31').filter(c => c.ref === p.ref).map(c => `${whenWord(c.at)}: ${c.what}`); if (cal.length) res.calendar = cal
  const notes = [L?.note, C?.notes].filter(Boolean).join('\n').split('\n').filter(Boolean).slice(-12).map(n => plain(n, 300)); if (notes.length) res.notes = notes
  if (p.leadId && !desk.voice) try {
    const log = await desk.db.rpc('contact_log', { p_lead: p.leadId, p_client_key: null, p_before: null, p_limit: 20 })
    res.texts_and_calls = (log || []).slice(0, 20).map(e => `${local(desk, e.occurred_at)}, ${plain(e.channel, 20)} ${e.direction === 'inbound' ? 'from them' : 'to them'}: ${plain(e.body || e.label || e.call_result, 240)}`)
  } catch (e) { desk.log?.('[athena] contact_log', e?.raw || e?.message) }
  return JSON.parse(JSON.stringify(res, (k, v) => (v === '' || v === null ? undefined : v)))
}

const done = async (desk, c, card) => {
  const id = await desk.admin('athena_act', { p: { agent_id: desk.me, message_id: desk.msg || null, kind: c.kind, status: 'done', who: c.who, words: c.words, lead_id: c.p?.leadId || null, policy_id: c.p?.policyId || null, payload: {}, undo: c.undo } })
  desk.cards.push({ type: 'done', action_id: id, ref: c.p?.ref, who: c.who, what: c.what || c.words, ...card })
  return { ok: true, saved: c.what || c.words }
}

const RUN = {
  find_people: async (desk, x) => {
    const today = wall(desk.now, desk.f.tz); const st = String(x.state || '').toUpperCase(); let l = desk.people.filter(p => p.kind !== 'team')
    if (x.status === 'needs_result') l = l.filter(p => p.needs); else if (x.status === 'needs_attention') l = l.filter(p => p.C?.stage === 'needs_attention'); else if (x.status === 'opted_out') l = l.filter(isOut); else if (x.status !== 'any') l = l.filter(p => p.key === x.status)
    if (st) l = l.filter(p => String(p.state).toUpperCase() === st)
    if (x.day) { const on = new Set(calendarOf(desk, x.day, x.day).map(c => c.ref)); l = l.filter(p => on.has(p.ref)) }
    return { count: l.length, people: l.slice(0, 40).map(p => `${p.name}: ${sub(p)}${p.needs ? ' · needs a result' : ''}${p.hot ? ` · replied ${local(desk, p.hot.hot_at)}` : ''}${p.L?.followAt && p.key === 'follow' ? ` · ${p.L.followAt < today ? 'was due' : 'due'} ${dayWord(p.L.followAt)}` : ''}`), ...(l.length > 40 ? { shown: 40 } : {}) }
  },
  // Reading is not doing: a full name she was given ("which client needs attention, and why") is enough, when only one has it.
  look_up: async (desk, x) => {
    const w = pin(desk, x.name, x.said, undefined, true); if (w.p) return about(desk, w.p)
    if (w.nth) return { they_mean: `“${plain(x.said, 40)}” is ${w.nth.name}, from the list you just gave. Answer about ${w.nth.name}`, ...await about(desk, w.nth) }
    if (w.is) return no(w.error)
    const same = desk.people.filter(p => x.name && norm(p.name) === norm(x.name)); if (same.length === 1 && !desk.cards.some(c => c.type === 'which')) return about(desk, same[0])
    return w
  },
  numbers: async (desk, x) => {
    const r = (fn, a) => desk.db.rpc(fn, a); const f = desk.f; const tz = f.tz
    if (x.about === 'campaigns') return { campaigns: ((desk.lists ||= await r('my_reactivation_lists') || [])).slice(0, 25).map(l => campaign(l, tz)) }
    if (x.about === 'dialer') return dialer(await r('my_dialer'), tz)
    if (x.about === 'sales') {
      const l = (await r('my_sales') || []).map(s => ({ ...s, day: wall(s.at, tz).slice(0, 10) })); const now = wall(desk.now, tz); const sum = a => `${a.length} ${a.length === 1 ? 'sale' : 'sales'}, $${a.reduce((t, s) => t + (Number(s.ap) || 0), 0).toLocaleString('en-US')} in yearly premium`
      const mon = (() => { const d = new Date(`${now.slice(0, 10)}T12:00Z`); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) })()
      return { today: sum(l.filter(s => s.day === now.slice(0, 10))), this_week: sum(l.filter(s => s.day >= mon)), this_month: sum(l.filter(s => s.day.slice(0, 7) === now.slice(0, 7))), this_year: sum(l.filter(s => s.day.slice(0, 4) === now.slice(0, 4))), all: sum(l), newest: l.sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 10).map(s => `${desk.people.find(p => p.leadId === s.lead_id)?.name || 'A lead'}: $${(Number(s.ap) || 0).toLocaleString('en-US')} a year, ${plain(s.carrier, 40) || 'no carrier'}, ${dayWord(s.day)}`) }
    }
    if (x.about === 'results') return results(await r('my_lead_results'))
    if (x.about === 'bills') return bills(await r('my_bills'), tz)
    if (x.about === 'pay') { const d = await r('my_pay'); const n = d && new Date(`${d.month}T12:00Z`); if (n) n.setUTCMonth(n.getUTCMonth() + 1); return pay(d, d && await r('my_pay', { p_month: n.toISOString().slice(0, 10) })) }
    if (x.about === 'weeks') return weeks(await r('my_campaign_weeks', { p_weeks: 8 }))
    const n = await r('my_notification_list') || []
    return { booking_hours: (f.hours || []).map(h => `${['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][h.weekday]} ${ampm(h.start)} to ${ampm(h.end)}`), blocked_days: f.blocked, live_transfers: f.products?.leads ? (f.live?.on ? 'on' : 'off') : 'not on their plan', notifications: n.filter(t => t.can_mute).map(t => `${plain(t.label, 60)}: ${t.muted ? 'off' : 'on'}`), time_zone: tz }
  },
  team_pay: async (desk, x) => {
    const today = `${wall(desk.now, desk.f.tz).slice(0, 7)}-01`, month = /^\d{4}-(0[1-9]|1[0-2])$/.test(x.month || '') ? `${x.month}-01` : today; const ask = (fn, a) => desk.db.rpc(fn, a).then(d => ({ d }), e => ({ e }))
    const refused = e => (['42501', 'off'].includes(e.code) ? no('They don’t lead a team with a Pay page right now, so there is nothing here about anybody else’s pay. Say: “I can only see your own pay.”') : e.code === 'who' ? no('Not somebody whose pay they can see. Say: “I can’t see that one.”') : e.code === '22023' ? no('That month is too far away. Two years back and a year ahead is what there is.') : null)
    const t = await ask('pay_team', { p_month: month }); if (t.e) { const w = refused(t.e); if (w) return w; throw t.e } const list = t.d.people || []
    if (!plain(x.name, 80) && !norm(x.said)) return teamPay(t.d)
    // the same way a teammate is found, among only the people this leader may open. A choice goes up as buttons, on her own desk.
    const w = pin({ ...desk, people: list.map(p => ({ ref: `team:${p.id}`, id: p.id, kind: 'team', key: 'team', name: plain(p.name, 80), state: '', status: p.level ? `Level ${p.level}` : 'On your team' })) }, x.name, x.said)
    if (w.error) return /^Nobody on their/.test(w.error) ? no(`Nobody whose pay they can see is called that.${(w.error.match(/ Nearest: [^.]*\./) || [''])[0]} Another Team Leader, Ohvara’s owner or somebody who left: “I can’t see that one.” Somebody else: say you don’t find the name and ask for it.`) : w
    const next = new Date(`${month}T12:00Z`); next.setUTCMonth(next.getUTCMonth() + 1); const [a, b] = await Promise.all([ask('pay_agent', { p_who: w.p.id, p_month: month }), month === today ? ask('pay_agent', { p_who: w.p.id, p_month: next.toISOString().slice(0, 10) }) : {}])
    if (a.e) { const r = refused(a.e); if (r) return r; throw a.e }
    return agentPay(a.d, b.d || null)
  },
  retention: async desk => retentionFacts(await desk.db.rpc('retention_for_me'), { now: +desk.now, when: iso => local(desk, iso) }),
  open_page: async (desk, x) => {
    let key = x.page; let label = PAGES[key]
    if (key === 'person') { const w = pin(desk, x.name, x.said, undefined, true); if (w.error) return w; if (w.p.kind === 'team') { key = 'p-team'; label = PAGES[key] } else { key = w.p.ref; label = w.p.name } }
    if (!label) return no('There is no such page.')
    if (/^p-team/.test(key) && !desk.f.on_team && !desk.f.team) return no('They aren’t on a team, so there is no Team page.')
    if (x.how === 'now' && !desk.open) desk.open = key; else desk.goes.add(key)
    return { ok: true, [x.how === 'now' ? 'opened' : 'link_under_your_answer']: label, say: 'If they asked you to do something you can’t (buy, pay, cancel, change, delete, stop, send), your answer starts with "I can’t" and what. If they only asked for the page, just say it’s open.' }
  },
  add_note: async (desk, x) => {
    const note = plain(x.note, 1000).trim(); if (!note) return no('What should the note say?')
    const w = pin(desk, x.name, x.said, p => p.kind !== 'team'); if (w.error) return w; const { p } = w
    const twice = `${p.ref}|${note}`; if (desk.did.has(twice)) return { ok: true, saved: 'Already saved a moment ago' }; desk.did.add(twice)
    const undo = p.kind === 'client' ? { policy: p.policyId, line: (await desk.db.rpc('agent_add_client_note', { p_policy: p.policyId, p_note: note })).line } : { event: await desk.db.rpc('add_inbound_note', { p_lead: p.leadId, p_note: note }) }
    return done(desk, { p, kind: 'note', who: p.name, words: `Note: “${note}”`, what: `note added, “${note}”`, undo })
  },
  todo: async (desk, x) => {
    const text = plain(x.text, 300); if (!text) return no('What is the to-do?')
    if (x.do === 'done') {
      const k = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ''); const words = k(text).split(' ').filter(w => w.length > 2); const l = (desk.f.todos || []).filter(t => words.length && words.every(w => k(t.text).includes(w)))
      if (l.length !== 1) return no(l.length ? `More than one fits: ${l.map(t => t.text).join('; ')}. Ask which.` : `No open to-do reads like that. Open: ${(desk.f.todos || []).slice(0, 15).map(t => plain(t.text, 80)).join('; ') || 'none'}`)
      if (desk.voice) return no('Ask them to tick it on the screen.')
      await desk.db.rpc('athena_todo_done', { p_id: l[0].id, p_on: true }); return done(desk, { kind: 'todo', who: 'To-do', words: `Done: ${plain(l[0].text, 200)}`, undo: { rpc: 'athena_todo_done', args: { p_id: l[0].id, p_on: false } } })
    }
    const o = opted(desk).find(p => ` ${norm(text)} `.includes(` ${norm(p.name)} `)) || (findFirst(desk, text)); if (o && cantReach(text)) return outNo(desk, o)
    if (x.remind && !x.due) return no('Ask when to remind them.')
    if (x.due && !(WHEN.test(x.due) && !Number.isNaN(Date.parse(x.due.length === 10 ? `${x.due}T00:00Z` : `${x.due}Z`)))) return no(`“due” has to be YYYY-MM-DD or ${AT}. Nothing was saved. Try again.`)
    if (desk.did.has(`todo|${text}`)) return { ok: true, saved: 'Already saved a moment ago' }; desk.did.add(`todo|${text}`)
    const t = await desk.db.rpc('athena_todo_add', { p_text: text, p_due: x.due || null, p_remind: !!x.remind })
    return done(desk, { kind: 'todo', who: x.remind ? 'Reminder' : 'To-do', words: `${text}${x.due ? `, ${whenWord(x.due)}${x.remind && x.due.length === 10 ? ' · 9:00 AM' : ''}` : ''}`, undo: { rpc: 'athena_todo_drop', args: { p_id: t.id } } })
  },
  preference: async (desk, x) => {
    if (x.what !== 'notification') { desk.theme = x.what; desk.cards.push({ type: 'theme', theme: x.what }); return { ok: true, saved: `${x.what} mode` } }
    if (typeof x.on !== 'boolean') return no('On or off?')
    const l = (await desk.db.rpc('my_notification_list') || []).filter(t => t.can_mute); const k = s => String(s).toLowerCase().replace(/s\b/g, '').replace(/[^a-z ]/g, ''); const w = k(x.kind).split(' ').filter(Boolean)
    const hit = l.filter(t => w.length && w.every(v => k(t.label).includes(v)))
    if (hit.length !== 1) return no(`Which one? They can turn these on or off: ${l.map(t => t.label).join(', ')}. The rest always come through.`)
    if (hit[0].muted === !x.on) return no(`“${hit[0].label}” is already ${x.on ? 'on' : 'off'}.`)
    await desk.db.rpc('set_notification_mute', { p_type: hit[0].type, p_muted: !x.on })
    return done(desk, { kind: 'alerts', who: 'Notifications', words: `${plain(hit[0].label, 80)} ${x.on ? 'on' : 'off'}`, undo: { rpc: 'set_notification_mute', args: { p_type: hit[0].type, p_muted: x.on } } })
  },
  draft_message: async (desk, x) => {
    if (/^(to )?(everyone|everybody|every ?one|all|all (of them|my|the) ?(leads|clients|people)?|(every|all) (lead|client)s?)$/.test(norm(x.said))) return no('One message to everyone isn’t something you write. Say you can’t text everyone at once, and that you can write one to a person they name.')
    const w = pin(desk, x.name, x.said, undefined, true); if (w.error) return w; const { p } = w; const words = String(x.words || '').trim().slice(0, 1500); if (!words) return no('What should it say?')
    if (desk.cards.filter(c => c.local).length >= 8) return no('Eight at a time. Send these first.')
    const mail = x.by === 'email'; const to = mail ? p.L?.email : p.phone
    if (!to) return no(`There is no ${mail ? 'email address' : 'phone number'} on file for ${p.name}.`)
    if (p.kind !== 'team' && await out(desk, p)) return outNo(desk, p)
    desk.cards.push({ type: 'show', local: mail ? 'mail' : 'sms', ref: p.ref, to, title: `${mail ? 'Email' : 'Text'} ${p.name}`, words, ...(mail ? { subject: plain(x.subject, 120) || 'Hello' } : {}), rows: [['To', `${p.name}, ${mail ? to : 'number on file'}`], ['From', `Your own ${mail ? 'Mail' : 'Messages'}. You press send`]], yes: mail ? 'Open in Mail' : 'Open in Messages' })
    return { ok: true, to: p.name, not_sent: 'The card is on the screen. They open it and press send themselves.' }
  },
  book: async (desk, x) => { if (!saidWhen(desk)) return no('They gave no day or time, and it isn’t yours to pick. Nothing was done. Ask when.'); const w = pin(desk, x.name, x.said, p => p.kind !== 'team'); return w.error ? w : await out(desk, w.p) ? outNo(desk, w.p) : show(desk, 'book', { ref: w.p.ref, at: x.at, label: x.label }) },
  free_up: async (desk, x) => { const w = pin(desk, x.name, x.said, p => p.kind !== 'team'); return w.error ? w : show(desk, 'free', { ref: w.p.ref }) },
  mark_result: async (desk, x) => { if (desk.f.deals && x.result === 'sold') return no('A sale goes on the deal form. Nothing was done yet: use submit_deal with what they told you.'); const w = pin(desk, x.name, x.said, p => p.kind !== 'team'); return w.error ? w : show(desk, 'result', { ...x, ref: w.p.ref }) },
  campaign: async (desk, x) => show(desk, { start: 'start_campaign', mode: 'campaign_mode', merge: 'merge_campaigns' }[x.do], x),
  start_calling: async desk => show(desk, 'dialer', {}),
  schedule: async (desk, x) => show(desk, { hours: 'hours', block_day: 'day_off', live_transfers: 'live' }[x.do], x),
  ask_team: async (desk, x) => {
    if (x.to === 'support') return show(desk, 'support', { text: x.text })
    const w = pin(desk, x.name, x.said, p => p.kind !== 'team'); return w.error ? w : await out(desk, w.p) ? outNo(desk, w.p) : show(desk, 'service', { ref: w.p.ref, kind: x.kind, note: x.text, best_time: x.best_time })
  },
  invite_agent: async (desk, x) => show(desk, 'invite', x),
  idea_save: async (desk, x) => show(desk, 'idea', x), ...ideaRun(done),
  handbook_change: async (desk, x) => show(desk, 'handbook', x), ...handbookRun,
  submit_deal: async (desk, x) => {
    if (!desk.f.deals) return no('Submit a deal isn’t on for them.')
    const v = Object.fromEntries(Object.entries(x).map(([k, s]) => [k, plain(s, 80).trim()]).filter(([, s]) => s))
    if (Object.entries(v).some(([k, s]) => !['phone', 'ap', 'draft'].includes(k) && privateNumber(s))) return no('That has a Social Security, license or bank number in it. It never goes in Ohvara. Nothing was filled in.')
    // P1284: with Pay on, the carrier's real products from Eterna's grid (names only). One that isn't on that list stays empty: they pick it on the form.
    const real = desk.f.pay && v.carrier && v.product ? await desk.db.rpc('my_pay_products', { p_carrier: v.carrier }).catch(() => null) : null; const flat = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '')
    const ap = Number(String(v.ap || '').replace(/[$,\s]/g, '')); const phone = String(v.phone || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
    const fill = { first: v.first, last: v.last, phone: phone.length === 10 ? phone : undefined, ap: ap > 0 && ap < 1e6 ? ap : undefined, carrier: v.carrier, product: (real?.length ? real : DEAL_PRODUCTS).find(p => flat(p) === flat(v.product || '')), approved: v.approved === 'yes' ? true : v.approved === 'waiting' ? false : undefined, draft: /^\d{4}-\d\d-\d\d$/.test(v.draft || '') ? v.draft : undefined,
      old: v.old === 'yes' || (v.old_carrier && v.old !== 'no') ? { yes: true, carrier: v.old_carrier || '' } : v.old === 'no' ? { yes: false } : undefined }   // P1281
    for (const k of [...desk.goes]) if (k.startsWith('deal:')) desk.goes.delete(k)
    desk.goes.add(`deal:${JSON.stringify(fill)}`)
    return { ok: true, link_under_your_answer: 'the deal, filled in', filled_in: Object.keys(JSON.parse(JSON.stringify(fill))), next: 'Tell them to open it below, check it and submit it there. It isn’t submitted yet.' }
  },
  call_sheet: async (desk, x) => {
    const info = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v, 200)]).filter(([, v]) => v))
    if (Object.entries(info).some(([k, v]) => k !== 'phone' && privateNumber(v))) return no('That has a Social Security, license or bank number in it. Nothing was saved. Those are asked for inside the carrier’s app.')
    if (Object.values(info).some(soundsLikeHealth)) return no('That has a health answer in it. Nothing was saved. Tell them to type health on the sheet, where only they can open it.')
    const mine = await desk.db.rpc('my_call_sheets'); if (!mine?.on) return no('Call sheets aren’t on for them.')
    const lead = desk.page?.ref ? desk.people.find(p => p.ref === desk.page.ref)?.leadId : null
    const was = mine.sheets.find(s => s.id === desk.sheet) || (lead && mine.sheets.find(s => s.lead_id === lead && !s.with_sheet)) || null
    const id = was?.id || desk.sheet || crypto.randomUUID(); const keys = Object.keys(info)
    const same = keys.filter(k => was?.info?.[k] === info[k]); if (keys.length && same.length === keys.length) return { ok: true, saved: 'Already on the sheet' }
    const s = await desk.db.rpc('call_sheet_save', { p_id: id, p_patch: { info, ...(was || desk.sheet ? {} : { came: 'new', call: desk.now.toISOString(), ...(lead ? { lead_id: lead } : {}) }) } })
    const bad = Object.keys(s.refused || {}); const ok = keys.filter(k => !bad.includes(k)); if (s.id !== desk.sheet && !desk.open) desk.open = `sheet:${s.id}`
    const wrong = bad.length ? { not_saved: `${bad.map(k => ON_SHEET[k]).join(', ')}: couldn’t be read. Ask again` } : {}
    if (!ok.length) return bad.length ? no(`${wrong.not_saved}.`) : { ok: true, opened: 'the call sheet' }
    const what = ok.map(k => ON_SHEET[k]).join(', ')   // what was filled in, never the answers: this line is kept in Activity
    return { ...await done(desk, { kind: 'sheet', who: 'Call sheet', words: `Filled in: ${what}`, what: `filled in ${what}`, undo: { rpc: 'call_sheet_save', args: { p_id: s.id, p_patch: { info: Object.fromEntries(ok.map(k => [k, was?.info?.[k] || ''])) } } } }), ...wrong, ...(ok.includes('ended') ? { next: 'The ending isn’t saved yet: tell them to tap Check and save on the sheet. A day is said in words, like Monday, December 28' } : {}) }
  },
}

export async function runTool(desk, name, input) {
  try {
    if (desk.f.ghost && !LOOKS.includes(name)) return no(`Say exactly this, and nothing else about it: “${LOOK_ONLY}” Nothing was done.`)
    if (name.startsWith('tracker_')) {
      const n = name.slice(8); if (!desk.tracker || !TRACK.includes(n)) return no('Only Team Leaders can use the Agents list.')
      const f = fit(TRACKER.find(t => t.name === n).input_schema, input); if (f.bad) return no(`${f.bad}. Nothing was done. Fix it and try again.`)
      const t = await desk.tracker(); const at = t.cards.length; const out = await runTracker(t, n, f.x)
      desk.cards.push(...t.cards.slice(at).map(c => ({ ...c, team: true }))); return out
    }
    const it = Object.hasOwn(RUN, name) && toolsFor(desk.f).find(t => t.name === name); if (!it) return no('There is no such tool.')
    const f = fit(it.input_schema, input); if (f.bad) return no(`${f.bad}. Nothing was done. Fix it and try again.`)
    return await RUN[name](desk, f.x)
  } catch (e) {
    if (!e?.shown) desk.log?.('[athena]', name, e?.raw || e?.message || e)
    return no(e?.shown ? `${e.message}. Nothing was done.`.replace(/([.!?])\. /, '$1 ') : 'That didn’t work. Nothing was done. Tell them to try again.')
  }
}
