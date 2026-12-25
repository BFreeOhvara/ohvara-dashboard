// P1248: turns what went wrong in a run into lines on the bug list (list.mjs), with one picture each in the vault.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, RUNS, address, db, plain, scrub } from './lib.mjs'
import { VAULT, add, day, folder, known } from './list.mjs'

const WHO = { empty: 'A new agent with nothing in it', full: 'An agent with leads and clients', leader: 'A Team Leader', recruit: 'A recruit', va: 'A VA', admin: 'An admin', 'signed out': 'Someone signed out' }
const where = p => [p.size && `on a ${p.size}`, p.theme === 'dark' && 'in dark mode'].filter(Boolean).join(' ')
const stop = s => /[.!?"”]$/.test(s) ? s : `${s}.`

// The same trouble in several places is one failure: the first one speaks, the others are named after it.
export function merge(problems) {
  const by = new Map()
  for (const p of problems) {
    const have = by.get(p.key), w = `${WHO[p.who] || p.who} ${where(p)}`.trim()
    if (!have) by.set(p.key, { ...p, pic: p.pic, also: [], me: w })
    else { if (w !== have.me && !have.also.includes(w)) have.also.push(w); have.pic ||= p.pic }
  }
  return [...by.values()]
}
export const sentence = p => stop(`${WHO[p.who] || 'The robot'} ${where(p)} ${p.did} and saw: ${p.saw}`.replace(/\s+/g, ' ').replace(/%%|\[\[|\]\]/g, ' ')) + (p.also.length ? ` Also: ${p.also.slice(0, 6).map(s => s[0].toLowerCase() + s.slice(1)).join('; ')}.` : '')

// The portal writes its own "[Automatic]" line when a page crashes for a signed-in person. A robot's are read here as failures;
// the lines themselves go away with the robot.
export async function crashLines(run) {
  const ids = run.people.map(p => p.id)
  if (!ids.length) return []
  const { data, error } = await db.from('bug_reports').select('reporter_id, description, page_url').in('reporter_id', ids).like('description', '[Automatic]%')
  if (error) throw new Error(`crash lines: ${scrub(error.message)}`)
  return data.map(r => {
    const saw = scrub((/ran into a problem": ([^\n]*)/.exec(r.description) || [, r.description])[1]), at = address(r.page_url || HOME)
    return { key: `crash ${at} ${plain(saw)}`, who: run.people.find(p => p.id === r.reporter_id)?.kind || '', size: '', theme: '', page: at, did: `opened ${at}`, saw: `This page ran into a problem (${saw})` }
  })
}

// Returns { filed: [], known: [] }. dry: nothing is written on the list; pictures go to .robot/shots.
export async function report(problems, { dry = false, log = console.log } = {}) {
  const out = { filed: [], known: [] }, at = dry ? join(RUNS, 'shots') : join(VAULT, folder()), fresh = []
  for (const p of merge(problems)) {
    const was = known(p.key)
    if (was === 'known') { out.known.push(p.key); log(`  known   ${p.key}`); continue }
    const pic = p.pic && `${plain(p.key.replace(/[:/]/g, ' ')) || 'failure'}.jpg`
    if (pic) { mkdirSync(at, { recursive: true }); writeFileSync(join(at, pic), p.pic) }
    const line = `${day()}: ${was === 'back' ? 'It came back. ' : ''}${sentence(p)}`
    log(`  ${dry ? 'would add' : 'ADDED    '} ${line}${pic ? ` (${dry ? '.robot/shots' : folder()}/${pic})` : ''}`)
    fresh.push(`- [ ] ${line}${pic ? ` ![[${folder()}/${pic}|240]]` : ''} %%${p.key}%%`); out.filed.push(p.key)
  }
  if (!dry && fresh.length) add(fresh)
  return out
}
