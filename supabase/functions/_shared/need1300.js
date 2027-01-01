// P1300 — "What new people need": the answers every new person asks their leader for, filled in once (rules.need) and said on the
// step where it's needed. An empty one says "Ask Marcus" with a button that asks, and the leader sees which are still empty.
// Pure: no React, no network. supabase/functions/_shared/need1300.js is a copy (npm run sync:athena; a test checks it).

// kind: link (https only) · text. ask = what the new person is asking for, after "Ask Marcus for". step = where it shows.
// extra = nice to have: nobody is sent asking for it, and it never counts as empty.
export const NEEDS = [
  { key: 'course_link', step: 'course_start', kind: 'link', label: 'Course link', hint: 'Blank opens XCEL’s own sign-in page.', extra: true },
  { key: 'course_login', step: 'course_start', kind: 'text', label: 'Who gives them the course login?', hint: 'Only who, like “Marcus” or “XCEL by email”. Never the login itself.', ask: 'the course login' },
  { key: 'discord', step: 'groups', kind: 'link', label: 'Discord link', ask: 'the Discord link' },
  { key: 'whatsapp', step: 'groups', kind: 'link', label: 'WhatsApp link', ask: 'the WhatsApp link' },
  { key: 'vtr_name', step: 'message', kind: 'text', label: 'Name of the VTR group', hint: 'They paste “Onboarding complete” there.', extra: true, eterna: true },
  { key: 'vtr_link', step: 'message', kind: 'link', label: 'VTR group link', ask: 'the VTR group link', eterna: true },
  { key: 'training_time', step: 'roleplay', kind: 'text', label: 'When is the daily training?', hint: 'Like “9 AM Eastern”.', ask: 'the training time' },
  { key: 'training_link', step: 'roleplay', kind: 'link', label: 'Training link', ask: 'the training link' },
  { key: 'practice', step: 'mocks', kind: 'text', label: 'How do they book practice calls?', hint: 'Like “Text me two times that work for you”.', ask: 'how to book practice calls' },
  { key: 'practice_link', step: 'mocks', kind: 'link', label: 'Link to book practice calls', hint: 'If you have one.', extra: true },
  { key: 'signoff_link', step: 'sign_off', kind: 'link', label: 'New Agent Sign Off, link to join', ask: 'the link for the sign off', eterna: true },
  { key: 'headshot', step: 'headshot', kind: 'text', label: 'Where does a headshot go?', hint: 'They can always add it on their page. Say here if it has to go somewhere else too.', extra: true },
]
export const NEED_MAX = 160
export const HTTPS = /^https:\/\/[^\s"<>]{4,300}$/
const forTeam = rules => NEEDS.filter(n => !(n.eterna && rules?.eterna === false))
// What's filled in. The course link lived in the team's course settings before this, so it stays saved there.
export const needsAll = rules => ({ ...(rules?.need || null), course_link: rules?.path?.course_link || '' })
export const needOf = (rules, key) => String(needsAll(rules)[key] || '').trim()
export const emptyNeeds = rules => forTeam(rules).filter(n => !n.extra && !needOf(rules, n.key))
export const needList = forTeam
export const needWord = key => NEEDS.find(n => n.key === key)?.ask || 'something'
// Bad = why it can't be saved, or ''. The database checks the same (team_need_rules).
export function needBad(v) {
  for (const n of NEEDS) {
    const x = String(v?.[n.key] || '').trim()
    if (!x) continue
    if (n.kind === 'link' && !HTTPS.test(x)) return `${n.label}: it starts with https://`
    if (n.kind === 'text' && x.length > NEED_MAX) return `${n.label} That’s too long.`
    if (n.kind === 'text' && SECRET.test(x)) return 'Only who gives them the login. Never the login itself.'
  }
  return ''
}
const SECRET = /pass\s*word|passcode|\bpw\b|\bpin\b\s*[:=]/i

// The states a leader can pick, and what the settings row says.
export const PICK_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')
export const emptyWord = rules => { const n = emptyNeeds(rules).length; return n ? `${n} still empty` : 'All filled in' }

// A step's own answers: links to open, a line to read, and what to ask for when it's empty.
// rules.held = filled in, but the team's private links only go to an email we know is theirs: later says so, and nobody has to ask.
const HELD = 'The link shows here once you’ve confirmed your email.'
export function needsFor(step, rules) {
  const held = k => (rules?.held || []).includes(k), mine = forTeam(rules).filter(n => n.step === step)
  if (!mine.length) return { say: '', links: [], asks: [] }
  const r = answers(step, rules, held)
  return mine.some(n => held(n.key)) ? { ...r, later: HELD } : r
}
function answers(step, rules, held) {
  const v = k => needOf(rules, k), open = (key, word) => (v(key) ? [{ key, link: v(key), word }] : [])
  const ask = (...keys) => keys.filter(k => !v(k) && !held(k)).map(k => ({ key: k, word: needWord(k) }))
  if (step === 'course_start') return { say: v('course_login') ? `Your login comes from ${v('course_login')}.` : '', links: [], asks: ask('course_login') }
  if (step === 'groups') return { say: '', links: [...open('discord', 'Open Discord'), ...open('whatsapp', 'Open WhatsApp')], asks: ask('discord', 'whatsapp') }
  if (step === 'roleplay') return { say: v('training_time') ? `Monday to Friday, ${v('training_time')}.` : '', links: open('training_link', 'Join the training'), asks: ask('training_time', 'training_link') }
  if (step === 'mocks') return { say: v('practice') ? `To book one: ${v('practice')}` : v('practice_link') ? 'Pick a time that works for you.' : '', links: open('practice_link', 'Book a practice call'), asks: v('practice_link') ? [] : ask('practice') }
  if (step === 'sign_off') return { say: '', links: open('signoff_link', 'Join the sign off'), asks: ask('signoff_link') }
  if (step === 'headshot') return { say: v('headshot') ? `It goes here: ${v('headshot')}` : '', links: [], asks: [] }
  if (step === 'message') return { say: v('vtr_name'), links: open('vtr_link', 'Open the group'), asks: ask('vtr_link') }
  return { say: '', links: [], asks: [] }
}
