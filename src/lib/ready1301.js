// P1301 (Brayden, Jan 1) — the next door, and only what's missing for it. There are two: Eterna's orientation (its Leader SOP names five things for it),
// then the first call. It only shows. Nothing here opens or closes a thing: Eterna lets them into orientation, and "Clear for calls" stays the leader's.
// One answer for the agent's page, the leader's list and Athena, from the same rules as the steps themselves, so the two never say something else.
// Pure: no React, no network. supabase/functions/_shared/ready1301.js is a copy (npm run sync:athena; a test checks it).
import { CHECKLIST, ETERNA_OK, anyMoved, carriersMet, daysSince, eternaSaysNo, isItemDone, shortDate, stepIndex, withRules } from './tracker1223.js'
import { contractState } from './contracts1300.js'
import { ORIENTATION, eternaOpen } from './packet1301.js'

const first = n => String(n || '').trim().split(/\s+/)[0] || ''
const listOf = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
const STEP = Object.fromEntries(CHECKLIST.map(i => [i.key, stepIndex(i.step)]))
// Ticked, shown by Eterna, or behind them already: what their list says about it.
const done = (p, key) => !!isItemDone(p, key) || (STEP[key] < stepIndex(p.step) && !eternaSaysNo(p, key))
const pastContracts = p => !!p.done?.contracts || stepIndex(p.step) > stepIndex('contracting')
// Eterna shows nothing about their carriers: what they or their leader said counts.
const signed = (p, r, now) => { const s = contractState(p, r, now); return s === 'hand' ? pastContracts(p) : s === 'signed' || s === 'met' }
const core = (p, r, now) => (contractState(p, r, now) === 'hand' ? pastContracts(p) : carriersMet(p, withRules(r)))
// Somebody Eterna never listed under My Requests (from before we read it) is in once a carrier moved for them.
const inEternaNow = p => ETERNA_OK.includes(p.packet?.st) || (!eternaOpen(p) && (anyMoved(p) || pastContracts(p)))
// Nobody writes down who was there. Signed up, and that week's four days are over: that counts, and so does the sign-off after it.
const weekOver = (p, now) => { const d = p.dates?.orientation_at; return done(p, 'signoff') || (d ? daysSince(d, now) > 3 : !!p.done?.orientation) }
const signedOff = (p, now) => { const d = p.dates?.signoff_session_at; return done(p, 'signoff') || (!!p.done?.sign_off && !!d && daysSince(d, now) > 0) }

// The doors. [key, is it done, the word for what's left]. you = the agent reads it.
const ORIENT = (p, r, now, you) => [
  ['eterna', inEternaNow(p), 'Eterna’s OK'], ['contracts', signed(p, r, now), 'carrier contracts'], ['academy_exam', done(p, 'academy_exam'), 'the Academy exam'],
  ['crm', done(p, 'crm'), 'Dialpad'], ['upline', done(p, 'upline'), you ? `${first(p.leader) && p.leader !== 'your leader' ? `${first(p.leader)}’s` : 'your leader’s'} form` : 'the upline form'],
]
// A license number says it all: no state gives one before the fingerprints it asks for.
const CALLS = (p, r, now) => [
  ['npn_issued', !!(p.npn || p.info?.npn), 'the license number'], ['carriers', core(p, r, now), 'core carriers'], ['academy_exam', done(p, 'academy_exam'), 'the Academy exam'], ['crm', done(p, 'crm'), 'Dialpad'],
  ['orientation', weekOver(p, now), p.dates?.orientation_at ? `orientation (from ${shortDate(p.dates.orientation_at)})` : 'orientation'],
  ['roleplay', done(p, 'roleplay'), 'roleplay'], ['mocks', done(p, 'mocks'), 'practice calls'], ['signoff', signedOff(p, now), 'the sign-off'],
]

// null = no door to show: not that far yet, on calls already, or a team without Eterna. Else { door, ok, title, left: [{ key, word }], line }.
export function readyOf(p, rules, { now = new Date(), you = false } = {}) {
  if (!p?.packet || rules?.eterna === false || p.out || p.step === 'selling' || stepIndex(p.step) < stepIndex('contracting') || isItemDone(p, 'cleared')) return null
  const door = isItemDone(p, 'orientation') || isItemDone(p, 'signoff') ? 'calls' : 'orientation', n = first(p.name) || 'They'
  const left = (door === 'calls' ? CALLS : ORIENT)(p, rules, now, you).filter(([, ok]) => !ok).map(([key, , word]) => ({ key, word })), ok = !left.length
  const title = ok ? `Ready for ${door}` : door === 'calls' ? `Before ${you ? 'your' : 'their'} first call` : 'Before orientation'
  const line = !ok ? `Left: ${listOf(left.map(l => l.word))}`
    : door === 'orientation' ? `${you ? 'Sign up' : `${n} can sign up`} by ${ORIENTATION.by}.`
      : you ? `${first(p.leader) && p.leader !== 'your leader' ? first(p.leader) : 'Your leader'} clears you for calls.` : 'Everything is done. Clearing them for calls is up to you.'
  return { door, ok, title, left, line }
}
// One short line for a row in a list: "Ready for orientation", "Left for orientation: Dialpad", "Left for calls: core carriers, Dialpad and 3 more".
export function readyWord(r, max = 3) {
  if (!r) return ''
  const w = r.left.map(l => l.word), few = w.length <= max ? w : [...w.slice(0, max - 1), `${w.length - max + 1} more`]
  return r.ok ? r.title : `Left for ${r.door}: ${listOf(few)}`
}
