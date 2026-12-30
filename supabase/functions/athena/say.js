// athena — P1235: the last look at her words before they're saved (Brayden's rules, Dec 23):
//   1. someone who opted out: she says so and offers the next lead to call, never another way to reach them;
//   2. every number comes from the data she was given; 3. no button is named unless it's on a card she just showed;
//   4. no question when only one person fits. A miss gets one more try; what is still wrong after that never goes out.
import { named, opted, nextUp, norm, nums } from './desk.js'
import { PAGES } from './tools.js'
import { unlooked, agencyLine, mustAsk } from './handbook.js'

const ANOTHER = /\b(an?other|different|some other|any other) (way|number|phone|channel|method|email|route|line|address)\b|\bin person\b|\bstop by\b|\bdrop by\b|\bknock\b|\bsocial media\b|\bfacebook\b|\blinkedin\b|\binstagram\b|\bwhatsapp\b|\bvoicemail\b|\bpostcard\b|\ba letter\b|\b(reach|contact|call|text|email|message|write)(ing)? (to )?(out to )?(him|her|them|\w+)( \w+)? (yourself|directly|personally|instead|from your own)\b|\bsupport (can|could|may|might|will|usually)\b|\bask (ohvara )?support\b|\b(opt|sign)(s|ed)? back in\b/i
const OUT = /\bopt(ed|s)?[ -]?outs?\b|\bdo[ -]?not[ -]?(call|contact|text)\b|\bdnc\b|\b(said|texted|replied) stop\b/i
const REACH = /\b(call|text|email|message|reach|contact|ring|dial|dm|visit|write|mail|send|hit up|follow up|remind|voicemail)\w*\b/i
export const cantReach = s => REACH.test(s)

const list = l => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0])
const nextWords = desk => { const x = nextUp(desk)[0]; return x ? ` Next to call: ${x.name}, ${x.why}.` : '' }
export const outWords = (desk, people) => `${people.length ? list(people.map(p => p.name)) : 'They'} asked not to be contacted, so I can’t help with that.${nextWords(desk)}`

// Numbers in her words that nothing she was given says.
const times = s => [...String(s).matchAll(/\b(\d{1,2}):(\d{2})\b/g)].map(m => `${Number(m[1]) % 12 || 12}:${m[2]}`)
export const madeUp = (words, sources) => {
  const known = new Set(sources.flatMap(x => nums(x).map(k => k.v))); const clock = new Set(sources.flatMap(times))
  return [...nums(words).filter(x => !known.has(x.v)), ...times(words).filter(t => !clock.has(t) && !(/:00$/.test(t) && known.has(t.split(':')[0]))).map(t => ({ v: t, money: true, at: t, time: true }))]
}
// "Tap Delete" when no card on the screen has it. The help answers may name the buttons they are about.
export function badButtons(words, system) {
  const help = system.toLowerCase(); const out = []
  for (const m of words.matchAll(/\b(?:tap|click|press|hit)(?:ping|ing)?\s+(?:on\s+)?(?:the\s+)?["“]?([^.,;:!?”"]*?)["”]?(?=\s+(?:button|on|in|to|and|or|when|if|at|there)\b|[.,;:!?”"]|$)/gi)) { const k = m[1].trim().toLowerCase(); if (/^hit/i.test(m[0]) && /\d|\b(numbers?|targets?|goals?|limits?|cap|standards?|minimum|levels?|month|it|them|they|you)\b/.test(k)) continue   // “hit the target” is no button
    if (!k || !help.includes(`tap ${k}`)) out.push(m[0].trim()) }
  if (/\bbuttons?\b/i.test(words)) out.push('button')
  return out
}
const ASKED_BACK = /\b(do|did) you (mean|want)\b|\bsay (yes|the word)\b|\breply\b[^.]*\byes\b|\bconfirm\b|\b(shall|should) i\b|\bwant me to\b/i

const CLAIM = /\b(i(['’]ve| have)?|it['’]s|that['’]s) (just )?(opened|added|saved|booked|marked|sent|turned|moved|set (up|it)|noted|scheduled)\b|\bopening\b|^(done|saved|added|booked|noted)\b/i
// "I can't find anyone named Lena" when Lena Fox is on their list.
const denied = (desk, words) => named(desk).filter(p => p.name.split(' ').some(w => w.length > 2 && new RegExp(`\\b(?:(?:can|could)(?:['’]t|not) find|(?:don|didn)['’]t (?:have|see|find)|no one|nobody|there(?:['’]s| is) no)(?: (?:a|an|any|anyone|anybody|someone|one|lead|client|person|named|called|is|by the name of))* ["“]?${w.replace(/[^\p{L}\p{N}-]/gu, '')}\\b(?!['’]s)`, 'iu').test(words)))
// P1238: nothing is on the list before the tap, and nobody is told when it will be built.
const LISTED = /\b(it|that|this|idea|them)(['’]s| is| are)? (now )?(on|added to) (the|our) list\b|\bwhen it['’]s live\b/i
const PASSED = /\b(passed|sent|forwarded|submitted) (it|that|this|them|your idea) (on|along|over|in|to)\b/i
// "Your mock call idea is on the list" is fine when there is one: two of its own words are in the chat.
const onIt = (desk, words) => { const t = new Set(norm(`${desk.text} ${words}`).split(' ')); return desk.ideas.some(i => { const k = [...new Set(norm(i.title).split(' '))].filter(w => w.length > 3); return k.length && k.filter(w => t.has(w)).length >= Math.min(2, k.length) }) }
const unlisted = (desk, words) => !!desk.ideas && !desk.missed && !desk.cards.some(c => c.type === 'done') && (PASSED.test(words) || (LISTED.test(words) && (desk.cards.some(c => c.type === 'show') || !onIt(desk, words))))
// Everything wrong with an answer, as words back to her. [] = it can go out.
export function wrong(desk, words, { system, context, used, first }) {
  const bad = []; const showing = desk.cards.some(c => c.type === 'show' || c.type === 'which')
  const out = outOf(desk, words)
  if (out && ANOTHER.test(words)) bad.push(['out', 'Someone here asked not to be contacted. Don’t suggest any other way or person to reach them. Say they asked not to be contacted, then the next lead to call.'])
  const m = desk.badNumbers = madeUp(words, [context, system, desk.text, ...used.map(u => JSON.stringify(u.out)), ...(desk.facts || []), ...desk.cards.map(c => JSON.stringify([c.title, c.words, c.rows, c.what]))])
  if (m.length) bad.push(['number', `Nothing you were given says ${m.map(x => x.at).join(', ')}. Use a number only as the data gives it, with what it is, or say you don’t have it.`])
  if (!showing) { const b = badButtons(words, system); if (b.length) bad.push(['button', `You named a button (${b.join(', ')}). You can’t see what buttons a page has. Open the page with open_page if it helps, and don’t name or mention a button.`]) }
  if (!desk.cards.length && !desk.open && !desk.goes.size && !desk.theme && CLAIM.test(words)) bad.push(['claim', 'You said you opened or did something, but you used no tool, so nothing happened. Use the tool now, or say it isn’t done.'])
  if (desk.cards.some(c => c.type === 'show' && !c.local) && /\b(is|are) (now )?(set|booked|scheduled|blocked|marked|saved|started|sent|moved|merged)\b(?! (aside|up))|\bi(['’]ve| have) (set|booked|scheduled|blocked|marked|saved|started|sent|moved|merged)\b/i.test(words)) bad.push(['waiting', 'That card is still waiting for their tap, so nothing has happened yet. Don’t say it is booked, set, marked or done. Say to check the card and tap it.'])
  if (unlisted(desk, words)) bad.push(['listed', 'Nothing is on the list until they tap That’s it on a card. Use idea_save if you haven’t, and say only “Here’s what I have.”'])
  const not = denied(desk, words); if (not.length) bad.push(['there', `${not.map(p => p.name).join(', ')} is on their list. Do what they asked for that person too, with the tool.`])
  // P1229: nothing about the agency without its page, and a question it has no answer to goes to the agency.
  if (unlooked(desk, words, used, `${context} ${system}`)) bad.push(['look', `You said how ${desk.f.handbook.agency} works without looking it up. Use handbook_look (or comp_grid for what a product pays) now, then answer from that, with the FROM line.`])
  if (first && mustAsk(desk, words)) bad.push(['ask', 'You said it isn’t in there, but you didn’t ask. Use handbook_ask now with one general question, and keep the part you do have.'])
  if (first && !desk.looked && !desk.cards.length && !used.some(u => u.out?.error) && ASKED_BACK.test(words) && !/\b(can|won)['’]?t\b|\bcannot\b/i.test(words)) bad.push(['asked', 'You asked instead of doing it. If it’s clear who or what they mean, use the tool now or answer now, for exactly what they asked and nobody else: the card or Undo is the check. Keep a question only when two really fit or something needed is missing.'])
  return bad
}
// Is this chat about someone who opted out?
const outHere = (desk, words) => { const n = named(desk, `${desk.text} ${words}`); return opted(desk).filter(p => n.includes(p) || p.ref === desk.page?.ref) }
const outOf = (desk, words) => OUT.test(desk.text) || OUT.test(words) || desk.outAsked?.size > 0 || outHere(desk, words).length > 0

// What goes out when a second try didn't fix it, and the words that are never left to the AI.
export function settle(desk, words, bad) {
  const asked = [...(desk.outAsked || [])]; const other = desk.cards.length > 0 || desk.open || desk.theme
  if (bad.some(([k]) => k === 'out') || (asked.length && !other)) words = outWords(desk, asked.length ? asked : outHere(desk, words))
  else if (asked.length && !OUT.test(words) && !/not to be contacted/i.test(words)) words = `${words} ${list(asked.map(p => p.name))} asked not to be contacted, so I left that out.`.trim()
  const kinds = new Set(bad.map(([k]) => k)); const drop = f => { words = words.split(/(?<=[.!?])\s+|\n+/).filter(x => !f(x)).join(' ').trim() }
  if (kinds.has('number')) { const vs = desk.badNumbers || []; drop(x => vs.some(b => (b.time ? times(x).includes(b.v) : nums(x).some(k => k.v === b.v) && (b.money || Number(b.v) > 20)))); if (!words) words = 'I don’t have that number.' }
  if (kinds.has('look')) { drop(x => agencyLine(desk, x)); if (!words) words = 'I want to get that one right. Ask me once more, with a few more words?' }
  if (kinds.has('there')) { drop(x => denied(desk, x).length); if (!words) words = 'I didn’t get that one. Try it once more with their full name.' }
  if (kinds.has('waiting')) words = 'Check the card, then tap it if it’s right.'
  if (kinds.has('listed')) { drop(x => LISTED.test(x) || PASSED.test(x)); if (!words) words = desk.cards.length ? 'Here’s what I have.' : 'Tell me a little more about it?' }
  if (kinds.has('claim')) {
    // "I've opened Billing" with nothing opened: the link to that page goes under her answer instead
    const l = words.toLowerCase(); const page = /\bopen(ed|ing)\b/.test(l) && Object.keys(PAGES).filter(k => l.includes(PAGES[k].toLowerCase()) && !/^p-team/.test(k)).sort((a, b) => PAGES[b].length - PAGES[a].length)[0]
    drop(x => CLAIM.test(x)); if (page) { desk.goes.add(page); words = `${words || 'I can’t do that one for you.'} The link below goes to ${PAGES[page]}.` } if (!words) words = 'That didn’t go through. Nothing was done.' }
  if (kinds.has('button')) { drop(x => /\bbuttons?\b/i.test(x) || /\b(tap|click|press)\b/i.test(x)); if (!words) words = desk.open || desk.goes.size ? 'That’s on this page.' : 'I can’t do that one for you.' }
  const which = desk.cards.filter(c => c.type === 'which')
  if (which.length === 1 && desk.cards.length === 1) { const f = new Set(which[0].rows.map(r => r.name.split(' ')[0])); words = `Which ${f.size === 1 ? [...f][0] : 'one'}?` }
  return words
}
