// P1222 — carrier names the way agents type them: nicknames, abbreviations, typos, stretched letters ("Baltyyy").
// 1. aliases: words a leader taught the bot by fixing a "Needs a carrier" alert (bot state 'carrier_aliases')
// 2. CARRIERS: the known list with its usual shorthand
// 3. a near-miss spelling of a long, distinctive carrier word ("Corbridge", "Baltimroe")
// Anything else is left to the AI reader (ai.js), and what nobody can read goes to the leaders. Never a guess.
import { rpc } from './services.js'

// InstaBrain sells Fidelity Life: one carrier under one name (Brayden, Dec 22). Not F&G (Fidelity & Guaranty).
export const FIDELITY_LIFE = 'Fidelity Life (InstaBrain)'
const FG = 'F&G'
// Names it was saved under before (deals.js renameCarriers).
export const RENAMED = { Instabrain: FIDELITY_LIFE, 'Fidelity Life': FIDELITY_LIFE }

// P1227: "insta" alone is the carrier InstaBrain here, unless it's about Instagram as a lead source ("insta lead", "off insta").
export const INSTA = /(?<!\b(?:from|off|via|through|on|my)\s+(?:an?\s+|the\s+|my\s+)?)\binsta\b(?![ \t-]*(?:gram\b|leads?\b|ads?\b|dms?\b|inbounds?\b|follow|page\b|posts?\b|story\b|stories\b|live\b|client\b))/i

// First match wins, so a longer name sits above a shorter one it contains (Lincoln Heritage before Lincoln).
export const CARRIERS = [
  ['Mutual of Omaha', /\b(mutual\s*of\s*omaha|united\s*of\s*omaha|m\.?o\.?o\b|moo\b|omaha)\b/i],
  ['Americo', /\bamerico\b/i],
  ['American Amicable', /\b(american[\s-]*amicable|amicable|amam|am\s*am)\b/i],
  ['Aetna', /\b(cvs\s*\/?\s*aetna|aetna|accendo|cvs)\b/i],
  ['Transamerica', /\b(transamerica|trans\s*america|transam|trans\s*am|trans|ta)\b/i],
  ['Corebridge', /\b(core\s*bridge|corebridge|aig|american\s*general)\b/i],
  ['Foresters', /\bforesters?\b/i],
  ['Royal Neighbors', /\b(royal\s*neighbou?rs?|rna)\b/i],
  ['Gerber', /\bgerber\b/i],
  ['Prosperity', /\bprosperity\b/i],
  ['Liberty Bankers', /\b(liberty\s*bankers?|lbl)\b/i],
  ['Ethos', /\bethos\b/i],
  [FG, /\b(f\s*(&|n|and)\s*g|fg|fidelity\s*(&|\+|n|and)?\s*guarant(y|ee))\b/i],
  ['American National', /\b(american\s*national|anico)\b/i],
  ['Security National', /\bsecurity\s*national\b/i],
  ['National Life', /\b(national\s*life|nat\s*life|nlg|lsw)\b/i],
  ['John Hancock', /\b(john\s*hancock|hancock)\b/i],
  ['Banner', /\b(banner|legal\s*(&|and)\s*general|lga)\b/i],
  ['Lincoln Heritage', /\blincoln\s*heritage\b/i],
  ['Lincoln', /\blincoln\b/i],
  ['SBLI', /\bsbli\b/i],
  ['Baltimore Life', /\b(baltimore(\s*life)?|balt(y|i|ie|imo)?|b-?more)\b/i],
  ['Assurity', /\bassurity\b/i],
  ['CICA', /\bcica\b/i],
  ['Polish Falcons', /\bpolish\s*falcons?\b/i],
  [FIDELITY_LIFE, /\b(insta[\s.\/_-]*brains?|fidelity\s*life)\b/i],
  ['GTL', /\b(gtl|guarantee\s*trust)\b/i],
  ['Sentinel', /\bsentinel\b/i],
  ['Protective', /\bprotective\b/i],
  ['Securian', /\bsecurian\b/i],
  ['Kansas City Life', /\b(kansas\s*city\s*life|kcl)\b/i],
  ['Senior Life', /\bsenior\s*life\b/i],
  ['UHL', /\b(uhl|united\s*home\s*life)\b/i],
  ['Columbian', /\bcolumbian\b/i],
  ['Great Western', /\bgreat\s*western\b/i],
  ['Globe Life', /\bglobe(\s*life)?\b/i],
  ['Colonial Penn', /\bcolonial\s*penn\b/i],
  ['North American', /\bnorth\s*american\b/i],
  ['Occidental Life', /\boccidental\b/i],
  // "Mutual" on its own is Mutual of Omaha here; another company's "Mutual" is not
  ['Mutual of Omaha', /(?<!\b(?:liberty|penn|northwestern|western|mass|ohio|family|columbus|minnesota)\s*)\bmutual\b(?!\s*(trust|fund|first))/i],
  [FIDELITY_LIFE, INSTA],                                        // last: any other carrier named in the post wins
]

// The leaders' pick list in Discord (25 at most; anything else is typed).
export const PICKS = ['Mutual of Omaha', 'Transamerica', 'Ethos', 'Americo', 'Corebridge', 'Baltimore Life', 'Aetna',
  'American Amicable', 'Foresters', 'Royal Neighbors', 'CICA', 'Liberty Bankers', 'F&G', 'Gerber', 'GTL', 'SBLI', 'Lincoln',
  'Protective', 'John Hancock', 'National Life', 'Senior Life', 'Banner', FIDELITY_LIFE, 'Prosperity', 'UHL']

// "Baltyyy" → "Baltyy" / "Balty", "MOOOO" → "MOO": a letter typed three or more times in a row.
const squash = (s, n) => s.replace(/(\p{L})\1{2,}/giu, (_, c) => c.repeat(n))
const clean = s => String(s || '').normalize('NFKC')

// An emoji that stands in for a word. Joined to the word before it, it finishes the name ("insta🧠", "core 🌉"); by
// itself it's the carrier only next to an amount or on a line with nothing else but deal words ("$900 🧠 WL", not
// "so smart 🧠"). Any other emoji is left to the AI, and to what leaders teach.
const EMOJI = { '🧠': FIDELITY_LIFE, '🐮': 'Mutual of Omaha', '🐄': 'Mutual of Omaha' }
export const emojiWords = s => clean(s).replace(/\u{FE0F}/gu, '')
  .replace(/\b(insta)[\s.\/_-]*🧠/giu, '$1brain ').replace(/\b(core)[\s.\/_-]*🌉/giu, '$1bridge ')
const DEAL_WORDS = /\b(ap|annual|premium|mo|month|monthly|total|wl|whole|life|term|fe|fex|final|expense|iul|gul|ul|mp|mortgage|protection|rop|imm|immediate|eft|draft(s|ing)?|today|inbound|outbound|lay|down|laydown|leads?|fresh|aged|insta|instagram|ig|fb|facebook|sold|closed|approved|issued|deal|app|his|hers|him|her|husband|wife|and|a|per|on|jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec|fidelity)\b/gi
const AP = '(?:\\$\\s*\\d[\\d,.]*k?(?:\\s*(?:ap|annual|\\/?\\s*mo(?:nth(?:ly)?)?)\\b)?|\\d\\s*ap\\b)'
const nextToAp = e => new RegExp(`${AP}\\s*${e}|${e}\\s*(?:\\$\\s*\\d|\\d[\\d,.]*k?\\s*ap\\b)`, 'iu')
function emojiCarrier(t) {
  for (const line of t.split('\n')) {
    const e = Object.keys(EMOJI).find(k => line.includes(k))
    if (e && (nextToAp(e).test(line) || !/\p{L}/u.test(line.replace(/\d(k|st|nd|rd|th)\b/gi, ' ').replace(DEAL_WORDS, ' ')))) return { name: EMOJI[e], word: e }
  }
  return null
}

// "Fidelity" and nothing that says which: Fidelity Life (InstaBrain) or F&G. The leaders are asked, every time.
// Typos count ("Fidelty"), and so does "fid".
const isFidelity = w => /^fid$/i.test(w) || (w.length >= 7 && typos(w.toLowerCase(), 'fidelity') <= 1)
const spellFidelity = t => t.replace(/\p{L}+/gu, w => (isFidelity(w) ? 'fidelity' : w))
export const whichFidelity = (text, aliases) => (findCarrier(text, aliases) ? null : clean(text).match(/\p{L}+/gu)?.find(isFidelity) || null)
export const WHICH_FIDELITY = `${FIDELITY_LIFE} or ${FG}`

// Long words that can't be mistaken for anything else, for typos.
const LONG = [['baltimore', 'Baltimore Life'], ['transamerica', 'Transamerica'], ['corebridge', 'Corebridge'], ['foresters', 'Foresters'],
  ['prosperity', 'Prosperity'], ['assurity', 'Assurity'], ['amicable', 'American Amicable'], ['securian', 'Securian'], ['instabrain', FIDELITY_LIFE], ['occidental', 'Occidental Life']]
// Letters added, dropped, changed or swapped between two words.
export function typos(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
function nearMiss(text) {
  for (const w of text.toLowerCase().match(/\p{L}{7,}/gu) || []) {
    for (const [long, name] of LONG) if (typos(w, long) <= (long.length >= 12 ? 2 : 1)) return { name, word: w }
  }
  return null
}

// How a learned word is stored and compared: lowercase letters and digits, repeated letters once ("Baltyyy" = "balty").
// An emoji-only word is kept as the emoji.
export function aliasKey(s) {
  const t = clean(s).toLowerCase()
  const k = t.replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/(\p{L})\1+/gu, '$1').trim()
  return k || t.replace(/[\s\u{FE0F}\u{200D}]/gu, '').slice(0, 12)
}

// The carrier a text names → { name, word } or null.
export function findCarrier(text, aliases = {}) {
  const t = spellFidelity(emojiWords(text))
  if (!t.trim()) return null
  const whole = aliasKey(t)
  if (aliases[whole]) return { name: aliases[whole].carrier, word: t.trim() }
  // a short learned word ("al") only counts when it's the whole carrier word, never somewhere inside a post
  for (const [k, a] of Object.entries(aliases)) {
    if (/[\p{L}\p{N}]/u.test(k) ? k.length >= 4 && ` ${whole} `.includes(` ${k} `) : t.includes(k)) return { name: a.carrier, word: k }
  }
  for (const v of new Set([t, squash(t, 2), squash(t, 1)])) {
    for (const [name, re] of CARRIERS) { const m = v.match(re); if (m) return { name, word: m[0] } }
  }
  return nearMiss(squash(t, 1)) || emojiCarrier(t)
}

// Everyday words that are also carriers. When the AI has read the post and says no carrier is meant ("banner day"), one
// of these in the text doesn't overrule it.
const EVERYDAY = /^(banner|lincoln|protective|prosperity|sentinel|mutual|omaha|baltimore|globe|occidental|north\s*american)$/i
export const everyday = word => EVERYDAY.test(String(word || '').trim())

// Words that are never a carrier's nickname, so a fix never teaches them.
const NEVER = new Set(('wl fe fex iul gul ul term whole life final expense burial mortgage protection mp annuity rop add add accidental eft imm ' +
  'immediate inbound outbound lay down laydown lead leads fresh aged sold closed close deal deals app apps approved issued draft drafts drafting ' +
  'ap mo month monthly annual premium total client husband wife spouse son daughter mom dad his hers him her he she and the a for with on in of to ' +
  'jan feb mar apr may jun jul aug sep sept oct nov dec today tomorrow monday tuesday wednesday thursday friday saturday sunday insurance company carrier').split(' ')
  .map(aliasKey))
export function teachable(raw) {
  const k = aliasKey(raw)
  if (k.length < 2 && /[\p{L}\p{N}]/u.test(k)) return false
  if (!k || k.length > 30 || k.split(' ').length > 3 || /^[\d\s]+$/.test(k)) return false
  if (k.split(' ').every(w => NEVER.has(w)) || whichFidelity(raw)) return false   // "Fidelity" is two carriers: always ask
  return !findCarrier(raw)                                       // already reads as a carrier: nothing to teach
}

// ── What leaders have taught it ─────────────────────────────────────────────────────────────────────────────────────
// Bot state 'carrier_aliases': { '<key>': { carrier, raw, by, at } }. This bot is the only writer, so it's kept in memory.
export const ALIASES = 'carrier_aliases'
let learned = null
export const aliasesNow = () => learned || {}
export async function loadAliases({ force = false } = {}) {
  if (!learned || force) learned = (await rpc('team_bot_state_get', { p_key: ALIASES })) || {}
  return learned
}
// → true when the word was saved (from now on it reads as that carrier)
export async function teach(raw, carrier, by) {
  if (!raw || !carrier || !teachable(raw)) return false
  await loadAliases()
  const next = { ...learned, [aliasKey(raw)]: { carrier, raw: String(raw).slice(0, 40), by: by || null, at: new Date().toISOString() } }
  await rpc('team_bot_state_put', { p_key: ALIASES, p_value: next })
  learned = next
  return true
}
export async function unteach(raw) {
  await loadAliases()
  const { [aliasKey(raw)]: gone, ...next } = learned
  if (!gone) return false
  await rpc('team_bot_state_put', { p_key: ALIASES, p_value: next })
  learned = next
  return true
}
