// P1293 — proves nothing got lost: everything today.mjs found in today's portal is on the list (list.mjs), and every home the list names is
// really in the new version, for the same person on the same size of screen. What's hidden is gone, and comes back with the one switch.
//   node scripts/p1293/prove.mjs <today's walk> <the new one's walk> [the new one's walk with Servicing on]     SHOW=40 lists more, NOTE=file writes the tables
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { LIST } from './list.mjs'

const [, , WAS, NOW, ON] = process.argv, MORE = Number(process.env.SHOW || 25)
const load = (dir, titles) => (dir && existsSync(dir) ? readdirSync(dir).filter(f => /^(agent|leader|recruit)-(desk|phone)-/.test(f)) : []).flatMap(f => {
  const [who, on] = f.split('-'); return JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')).flatMap(p => [...(p.things.length ? p.things : ['page']), ...(titles && p.title ? [`title ${p.title}`] : [])].map(t => ({ who: who[0].toUpperCase(), on: on[0].toUpperCase(), where: p.where, thing: t })))
})
const pat = s => { const i = s.indexOf('~'), at = s.slice(0, i).trim(), what = s.slice(i + 1).trim(); return { s, at: at && new RegExp(at), what: what && new RegExp(what) } }
const hits = (p, x) => (!p.at || p.at.test(x.where)) && (!p.what || p.what.test(x.thing))
const lines = Object.entries(LIST).flatMap(([page, l]) => l.map(([what, who, on, todo, home, why, was, now], i) => ({ id: `${page} ${i + 1}`, page, what, who, on, todo, home, why, was: was.map(pat), now, seen: 0 })))
const was = load(WAS), now = load(NOW, true), back = load(ON, true), lost = new Map()

for (const x of was) {
  const on = lines.filter(l => l.who.includes(x.who) && l.on.includes(x.on) && l.was.some(p => hits(p, x)))
  on.forEach(l => { l.seen++ })
  if (!on.length) { const k = `${x.where} ~ ${x.thing}`; lost.set(k, [...(lost.get(k) || []), x.who + x.on]) }
}
const no = []
for (const l of lines) {
  if (l.was.length && !l.seen) no.push(`${l.id}: “${l.what}” isn’t in today’s walk`)
  if (l.now === 'servicing' || l.now === 'gone') {
    const still = now.find(x => l.who.includes(x.who) && l.was.some(p => p.what && hits(p, x)))
    if (still) no.push(`${l.id}: hidden, but ${still.who}${still.on} still sees ${still.where} ~ ${still.thing}`)
    if (l.now === 'servicing' && back.length && !back.some(x => l.was.some(p => hits(p, x)))) no.push(`${l.id}: “${l.what}” doesn’t come back with the switch`)
    continue
  }
  for (const who of l.who) for (const on of l.on) {
    if (!now.some(x => x.who === who && x.on === on)) continue
    for (const p of l.now.map(pat)) if (!now.some(x => x.who === who && x.on === on && hits(p, x))) no.push(`${l.id} ${who}${on}: “${l.what}” has no home at ${p.s}`)
  }
}
const n = k => lines.filter(l => l.todo === k).length, things = new Set(was.map(x => `${x.where} ~ ${x.thing}`)).size
console.log(`today: ${things} things in ${new Set(was.map(x => x.where)).size} places · the new one: ${new Set(now.map(x => `${x.where} ~ ${x.thing}`)).size} in ${new Set(now.map(x => x.where)).size} · list: ${lines.length} lines (${n('keep')} keep, ${n('join')} join, ${n('move')} move, ${n('hide')} hide)`)
console.log(`${lost.size} of today’s things are on no line`); [...lost].slice(0, MORE).forEach(([k, w]) => console.log(`  ${[...new Set(w)].join(' ')}  ${k.slice(0, 150)}`))
console.log(`${no.length} homes to check`); no.slice(0, MORE).forEach(x => console.log(`  ${x.slice(0, 230)}`))
if (process.env.NOTE) {
  const W = { A: 'Agent', L: 'Team Leader', R: 'Recruit', AL: 'Everybody' }, S = { D: 'computer', P: 'phone', DP: 'both' }, cell = s => s.replaceAll('|', '\\|')
  writeFileSync(process.env.NOTE, Object.entries(LIST).map(([page, l]) => `### ${page}\n\n| Today | Who, where | | In the new one | Why |\n|---|---|---|---|---|\n${l.map(([what, who, on, todo, home, why]) => `| ${cell(what)} | ${W[who]}, ${S[on]} | ${todo} | ${cell(home)} | ${cell(why)} |`).join('\n')}`).join('\n\n'))
}
process.exitCode = lost.size || no.length ? 1 : 0
