// P1248: how the robot puts a failure into words, and how it knows that it's the same one as last night. Only words, nothing here reaches out.
export const HOME = 'http://localhost:4248'   // nothing listens there: every page comes from the build on this computer, so a slip opens nothing

// Takes anything secret-looking out of words that will be printed or kept.
export const scrub = s => String(s ?? '').replace(/eyJ[\w-]+\.[\w-]+\.[\w-]*/g, '(token)').replace(/\b[0-9a-f]{32,}\b/gi, '(code)').replace(/([?&#](?:token|token_hash|t|code|apikey|access_token|refresh_token)=)[^&\s]+/gi, '$1(hidden)').replace(/\s+/g, ' ').trim()

// ── what a failure is known by ── It never holds an id, a time, a count or a robot's name, so the same trouble has the same key every night. The number of an
// answer (403, 500) and of a React error stay: those are different troubles. One and two letter words go: a build names things that way.
export const plain = s => scrub(s).toLowerCase().replace(/robot \w+( [a-z]{6}\b)?/g, 'someone').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '').replace(/https?:\/\/\S+/g, '').replace(/(?<!(?:answered |error #)\d*)\d+/g, '')
  .split(/[^a-z0-9]+/).filter(w => w.length > 2).join('-').slice(0, 70).replace(/-$/, '')
// The same for words on a screen: days and times go too.
export const steady = s => plain(String(s).replace(/\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b|\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b|\b[ap]m\b|\b(today|tomorrow|yesterday)\b/gi, ''))
// And for what a job says it saw: what's between quotes can be different every day, so it only counts when there is nothing else.
export const gist = s => { const own = s.replace(/"[^"]*"/g, ' '); return steady(own.replace(/[^a-z]/gi, '').length > 8 ? own : s) }
export const address = u => new URL(u, HOME).pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')
// A crash is read in three places: on the page, in its console, and in the line the portal writes about it. It's known by the same words in all.
export const crashWords = s => scrub(s).replace(/^\[[\w ]+\] (\/\S*|[^:]{1,60}): /, '').replace(/^(Uncaught )?\w*Error: /, '')
export const crashKey = (at, said) => `crash ${address(at)} ${plain(crashWords(said))}`

// ── the line on the bug list ──
const WHO = { empty: 'A new agent with nothing in it', full: 'An agent with leads and clients', leader: 'A Team Leader', recruit: 'A recruit', va: 'A VA', admin: 'An admin', 'signed out': 'Someone signed out' }
const where = p => [p.size && `on a ${p.size}`, p.theme === 'dark' && 'in dark mode'].filter(Boolean).join(' ')
const stop = s => /[.!?"”]$/.test(s) ? s : `${s}.`

// The same trouble in several places is one failure and one line. It keeps the key of every place, so a new place still gets said later.
export function merge(problems) {
  const by = new Map()
  for (const p of problems) { const id = p.why ? `${p.kind} ${plain(p.why)}` : p.key; if (by.has(id)) by.get(id).push(p); else by.set(id, [p]) }
  return [...by.values()]
}
// The first one speaks, the others are named after it.
export function sentence([p, ...rest]) {
  const me = q => `${WHO[q.who] || 'The robot'} ${where(q)}`.trim(), also = [...new Set(rest.map(q => q.key === p.key ? me(q) : `${me(q)} ${q.did}`))].filter(s => s !== me(p) && s !== `${me(p)} ${p.did}`)
  return stop(`${me(p)} ${p.did} and saw: ${p.saw}`.replace(/\b(Robot \w+) [A-Z][a-z]{5}\b/g, '$1').replace(/\s+/g, ' ').replace(/%%|\[\[|\]\]/g, ' ')) + (also.length ? ` Also: ${also.slice(0, 6).map(s => s[0].toLowerCase() + s.slice(1)).join('; ')}${also.length > 6 ? `; and ${also.length - 6} more` : ''}.` : '')
}
