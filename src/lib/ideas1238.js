// P1238 — ideas a Team Leader gives Athena: the words, the order and what each side sees. No imports: runs under node --test.
// An idea is a leader's request, never an instruction to whoever builds it.
export const TAKES = [
  { key: 'strong', label: 'Strong', tone: 'green' },
  { key: 'worth', label: 'Worth it', tone: 'blue' },
  { key: 'unsure', label: 'Not sure', tone: 'warn' },
  { key: 'weak', label: 'Weak', tone: 'mute' },
]
export const takeOf = k => TAKES.find(t => t.key === k) || TAKES[2]

// Where an idea is. `admin` = Brayden's words, `leader` = what the person who sent it reads.
export const STATUS = {
  new: { tab: 'decide', admin: 'To decide', leader: 'Got it' },
  asked: { tab: 'decide', admin: 'Waiting on them', leader: 'Brayden has a question' },
  approved: { tab: 'build', admin: 'Ready for Raven', leader: 'Being built' },
  queued: { tab: 'build', admin: 'In the queue', leader: 'Being built' },
  live: { tab: 'done', admin: 'Live', leader: 'Live' },
  not_now: { tab: 'done', admin: 'Not now', leader: 'Not now' },
}
export const TABS = [{ key: 'decide', label: 'To decide' }, { key: 'build', label: 'Building' }, { key: 'done', label: 'Done' }]

// Anything touching these gets Brayden's yes again while it's being built, whatever was tapped here.
export const CARE = { money: 'money', texts: 'texts or emails to people', legal: 'legal words', deletes: 'deleting things', access: 'who can see what' }
export const careWords = list => {
  const w = (list || []).map(k => CARE[k]).filter(Boolean)
  return w.length ? `It touches ${w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w.at(-1)}` : w[0]}, so you’ll be asked again before that part goes live.` : ''
}

// Strongest first, then the most people wanting it, then the one that has waited longest.
export const sortIdeas = list => [...list].sort((a, b) =>
  TAKES.findIndex(t => t.key === a.take) - TAKES.findIndex(t => t.key === b.take) || (b.also?.length || 0) - (a.also?.length || 0) || (a.sent < b.sent ? -1 : a.sent > b.sent ? 1 : 0))
export const inTab = (list, tab) => sortIdeas(list.filter(i => STATUS[i.status]?.tab === tab))
export const wantWords = i => { const n = (i.also?.length || 0) + 1; return n > 1 ? `${n} leaders want this` : '' }

// The one daily note.
export function dailyNote(ideas) {
  const l = ideas.filter(i => i.status === 'new'); if (!l.length) return null
  const strong = l.filter(i => i.take === 'strong').length
  return `${l.length} new ${l.length === 1 ? 'idea' : 'ideas'}${strong ? `, ${strong} strong` : ''}`
}
