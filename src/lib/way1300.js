// P1300 — the way to the first sale, for somebody licensed who's on a team and hasn't sold yet. The same steps as the recruit's own
// portal (path1234.js), said in five words on their Overview: your info, contracts, training, first call, first sale. It goes away
// by itself with the first sale. Pure: no React, no network.
import { hasNpn, pathView } from './path1234.js'
import { todayOf, todayWords } from './plan1246.js'
import { anyMoved, shortDate } from './tracker1223.js'
import { contractsOf, readLine } from './contracts1300.js'
import { hasIt } from './turns1300.js'
import { fixWords } from './packet1301.js'
import { readyOf } from './ready1301.js'

export const WAY = [['start', 'Your info'], ['join', 'Contracts'], ['train', 'Training'], ['call', 'First call'], ['sale', 'First sale']]
const LATER = { join: me => `${me.leader || 'Your leader'} starts them when your info is in`, train: () => 'Opens once your contracts are started', call: () => 'When your training is done', sale: () => 'Submit it here the day you get it' }

// me = the person as their own page gets them (my_way): a recruit's `me`, plus first_call = when they first called or took one.
// → { t (todayOf, or kind 'call' / 'sale' when the steps are done), words, steps: [{ key, label, state, line, items }], n, of }
// state: done · now · going (moves by itself, next to the rest) · later
export function wayOf(me, rules, now = new Date()) {
  const t0 = todayOf(me, rules, now), { stages } = t0.view || pathView(me, rules), at = k => stages.find(s => s.key === k), done = !t0.next && t0.kind !== 'sign'
  const t = done ? { ...t0, kind: me.first_call ? 'sale' : 'call' } : t0
  const items = k => (k === 'train' ? [...(at('train')?.items || []), ...(at('calls')?.items || [])] : at(k)?.items || [])
  const must = k => items(k).filter(i => !i.daily && !i.side && !i.optional)
  const state = k => (k === 'call' ? me.first_call ? 'done' : done ? 'now' : 'later' : k === 'sale' ? done && me.first_call ? 'now' : 'later'
    : items(k).some(i => i.state === 'now') || (k === 'join' && t.kind === 'sign') ? 'now' : must(k).every(i => i.state === 'done') ? 'done' : k === 'join' ? at('join')?.state === 'going' ? 'going' : 'later' : t.meanwhile?.some(i => items(k).some(x => x.key === i.key)) ? 'going' : 'later')
  // P1301: contracts are with Eterna until it says yes. No carrier has them before that.
  const line = (k, s) => { const l = must(k), d = l.filter(i => i.state === 'done').length
    if (s === 'done') return k === 'call' ? shortDate(me.first_call) : 'Done'
    if (k === 'call' || k === 'sale') return s === 'now' ? (k === 'call' ? 'You’re ready' : LATER.sale(me)) : LATER[k](me)
    return s === 'going' ? (k !== 'join' ? 'You can start now' : me.packet && rules?.eterna !== false && !anyMoved(me) ? 'With Eterna' : 'With the carriers') : s === 'now' || d ? `${d} of ${l.length} done` : LATER[k](me) }
  const steps = WAY.map(([key, label]) => { const s = state(key); return { key, label, state: s, line: line(key, s), items: items(key) } })
  return { t, words: wayWords(me, t, rules), steps, n: steps.filter(s => s.state === 'done').length, of: steps.length }
}
export function wayWords(me, t, rules) {
  if (t.kind === 'call') return { title: 'Take your first call', line: `Everything’s done. ${me.leader || 'Your leader'} cleared you for calls.` }
  if (t.kind === 'sale') return { title: 'Get your first sale', line: 'When somebody says yes, submit the deal here. Your team sees it, and your pay starts showing up.' }
  return todayWords(me, t, rules)
}

// For Athena: where somebody stands, in lines she can answer from. home = my_way(). Nothing when they don't have it.
export function wayText(home, now = new Date()) {
  const { me, rules } = home || {}
  if (!home?.on || !me) return ''
  const w = wayOf(me, rules, now), cars = contractsOf(me, { rules, leader: me.leader || undefined, now }), turns = Object.keys(me.turns || {}), door = readyOf(me, rules, { now, you: true })
  return [`Next: ${w.words.title}. ${w.words.line || ''}`.trim(), `Steps: ${w.steps.map(s => `${s.label} (${s.line})`).join('; ')}`,
    door ? `${door.title}. ${door.line}` : '', // P1301: what's left before orientation, then before their first call
    turns.length ? `Their leader: ${hasIt(me, turns[0], now)}${me.turns.stuck ? ' They tapped I’m stuck and wait for an answer.' : ''}` : '',
    cars.length ? `Their carriers${me.read_at && rules?.eterna !== false ? ` (${readLine(me.read_at, now)})` : ''}: ${cars.map(c => `${c.name}: ${[c.word, c.line].filter(Boolean).join('. ')}`).join('; ')}` : ''].filter(Boolean).join('\n')
}

// P1301: what Eterna wants fixed, for somebody on the way and for somebody who sells already ({ on: false, fix }). Eterna's own words, for that one person.
export function fixText(home) {
  const { me, rules } = (home?.on ? home : home?.fix) || {}, f = me && fixWords(me, rules)
  return f ? [f.title, f.text && `Eterna’s words: “${f.text}”`, f.line, f.how].filter(Boolean).map(s => (/[.!?”]$/.test(s) ? s : `${s}.`)).join(' ') : ''
}

// ── The first questions, one screen each ──
// Only what we don't know yet, so nobody types something twice. Each screen says which one it is and how many there are. MUST = the boxes a later step
// needs, so a screen doesn't let go while one is empty. Covered = filled in, and hidden from a leader until it's shared.
export const MUST = { name: ['first', 'last'], live: ['street', 'city', 'state', 'zip'], reach: ['phone', 'email'] }
export const filled = (me, k) => !!String(me.info?.[k] || '').trim() || (me.covered || []).includes(k)
export function screensOf(me) {
  return [['npn', hasNpn(me) && !!me.states?.length], ['before', !!me.before], ...Object.entries(MUST).map(([k, boxes]) => [k, boxes.every(b => filled(me, b))]), ['share', !!(me.agreed || me.agreed_at)]].map(([key, done]) => ({ key, done }))
}
export const openScreens = me => screensOf(me).filter(s => !s.done).map(s => s.key)
// "Tell us about you": the same without the license and the old agency, which are steps of their own.
export const infoScreens = me => openScreens(me).filter(k => MUST[k] || k === 'share')
export const screenWords = n => `${n === 1 ? 'One short screen' : `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][n] || n} short screens`}. You only do this once.`
