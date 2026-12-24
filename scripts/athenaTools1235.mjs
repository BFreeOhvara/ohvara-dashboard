// P1235 — does the AI company accept what she sends, for every kind of person? One short real message each, with the exact
// tools and words that person's Athena gets, then the same with the tools P1238 (ideas) and P1241 (call sheet) will add.
// On Dec 23 a Team Leader's list was too big and every message failed, while the tests only ever used an agent's list.
// Run it after adding or changing any of her tools. PAID (under a cent): only on Brayden's yes. Keys as in athenaBench1235.mjs.
//   node scripts/athenaTools1235.mjs
import { world, NOW, TZ } from './athenaWorld1235.mjs'
import { handle } from '../supabase/functions/athena/core.js'
import { micros, MODEL } from '../supabase/functions/_shared/athenaRun1224.js'

const words = (...k) => ({ type: 'object', additionalProperties: false, properties: Object.fromEntries(k.map(x => [x, { type: 'string', description: `${x.replaceAll('_', ' ')}, or ""` }])), required: k })
export const COMING = [
  ['idea_find', 'what'], ['idea_save', 'want', 'why', 'who_it_helps', 'today', 'simplest', 'touches', 'risks', 'my_take', 'reason', 'their_words'], ['idea_add_me', 'idea', 'reason'], ['idea_status', 'idea'], ['team_setting', 'which', 'value'],
  ['call_sheet_open', 'name', 'said'], ['call_sheet_fill', 'name', 'said', 'phone', 'email', 'address', 'state', 'birth_date', 'birth_place', 'height', 'weight', 'tobacco', 'health', 'doctor', 'job', 'income', 'beneficiary', 'beneficiary_birth_date', 'draft_day', 'budget', 'why_they_called', 'lead_type', 'source'],
  ['call_sheet_sold', 'name', 'said', 'policy_number', 'premium', 'carrier', 'draft_date'], ['call_sheet_not_sold', 'name', 'said', 'reason', 'next_date'],
].map(([name, ...k]) => ({ name, description: `Not built yet: ${name.replaceAll('_', ' ')}.`, input_schema: words(...k) }))
export const KINDS = [['agent, no team', { onTeam: false }], ['agent on a team', {}], ['Team Leader', { leader: true }], ['Team Leader with the Agents list (Test Agent, Saint Imperial)', { tracker: true }]]
const OLD = ['start_calling', 'invite_agent', 'numbers', 'preference']
// Tools added on top; "strict" ones are also held to the exact blanks by the AI company, to see how much room is left.
const WAYS = [
  ['as she is', l => l],
  ['+ the 9 coming', l => [...l, ...COMING]],
  ['+ the 9 coming, 2 of them strict', l => [...l, ...COMING.map(t => (['idea_save', 'call_sheet_fill'].includes(t.name) ? { ...t, strict: true } : t))]],
  ['the old way (Dec 23), nearly all strict', l => l.map(t => (OLD.includes(t.name) ? t : { ...t, strict: true }))],
]

if (process.argv[1]?.endsWith('athenaTools1235.mjs')) {
  const KEY = process.env.ANTHROPIC_API_KEY; const VIA = process.env.ATHENA_TEST_URL; let spent = 0; let bad = 0
  if (!KEY && !VIA) { console.error('Set ANTHROPIC_API_KEY first. This run is paid.'); process.exit(1) }
  const send = async body => {
    const r = await fetch(VIA || 'https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(90000), headers: { 'content-type': 'application/json', ...(VIA ? { 'x-test': process.env.ATHENA_TEST_CODE } : { 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }) }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`claude ${r.status} ${(await r.text()).slice(0, 260)}`)
    const j = await r.json(); const u = j.usage; spent += micros({ in: u.input_tokens, out: u.output_tokens, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0 }, MODEL); return j
  }
  await Promise.all(KINDS.map(async ([who, x]) => { for (const [how, change] of WAYS) {
    const w = world(x); let n = 0; const t0 = Date.now()
    const call = b => { const c = { ...b, tools: change(b.tools) }; n = c.tools.length; return send(c) }
    await handle({ action: 'say', text: 'how many clients do i have?', page: { key: 'p-overview' }, tz: TZ }, { ...w.ctx, now: NOW, call })
    if (w.errors.length && !/strict/.test(how)) bad++   // the two "strict" lines only show how much room is left
    console.log(`${w.errors.length ? 'FAILS' : 'works'}  ${who}, ${how}: ${n} tools, ${Date.now() - t0} ms. ${w.errors[0] || w.last().text}`)
  } }))
  console.log(`$${(spent / 1e6).toFixed(4)}`); process.exitCode = bad ? 1 : 0
}
