// P1248: a failure becomes one plain line on the bug list (public.bug_reports) and one picture in the vault. Never the same one twice.
// The line is saved signed in as a robot, so nobody's bell rings, then handed to Test Agent so it stays when the robot goes.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, RUNS, TEST_AGENT, address, asPerson, db, make, plain, scrub, signIn } from './lib.mjs'

const VAULT = 'C:/Users/freem/obsidian-mind'
const WHO = { empty: 'A new agent with nothing in it', full: 'An agent with leads and clients', leader: 'A Team Leader', recruit: 'A recruit', va: 'A VA', 'signed out': 'Someone signed out' }
const MARK = '[Robot] '
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
const where = p => [p.size && `on a ${p.size}`, p.theme && `in ${p.theme} mode`].filter(Boolean).join(' ')
const stop = s => /[.!?]$/.test(s) ? s : `${s}.`

// The same trouble in several places is one failure: the first one speaks, the others are named after it.
export function merge(problems) {
  const by = new Map()
  for (const p of problems) {
    const have = by.get(p.key)
    if (!have) by.set(p.key, Object.assign(Object.create(Object.getPrototypeOf(p), Object.getOwnPropertyDescriptors(p)), { also: [] }))
    else { const w = `${p.who} ${where(p)}`.trim(); if (w !== `${have.who} ${where(have)}`.trim() && !have.also.includes(w)) have.also.push(w); if (!have.pic && p.pic) Object.defineProperty(have, 'pic', { value: p.pic, configurable: true }) }
  }
  return [...by.values()]
}
export const sentence = p => stop(`${WHO[p.who] || 'The robot'} ${where(p)} ${p.did} and saw: ${p.saw}`.replace(/\s+/g, ' ')) + (p.also?.length ? ` Also: ${p.also.slice(0, 6).join(', ')}.` : '')

// The portal writes its own "[Automatic]" line when a page crashes for a signed-in person. A robot's are read here as failures;
// the lines themselves go away with the robot.
export async function crashLines(run) {
  const ids = run.people.map(p => p.id)
  if (!ids.length) return []
  const { data, error } = await db.from('bug_reports').select('reporter_id, description, page_url').in('reporter_id', ids).like('description', '[Automatic]%')
  if (error) throw new Error(`crash lines: ${scrub(error.message)}`)
  return data.map(r => {
    const saw = scrub((/ran into a problem": ([^\n]*)/.exec(r.description) || [, r.description])[1]), at = address(r.page_url || HOME)
    return { key: `crash ${at} ${plain(saw)}`, who: (run.people.find(p => p.id === r.reporter_id)?.as || ''), size: '', theme: '', page: at, did: `opened ${at}`, saw: `This page ran into a problem (${saw})`, shot: null }
  })
}

// Returns { filed: [], known: [], lines: [] }. dry: nothing is saved on the bug list; pictures go to .robot/shots.
export async function report(run, problems, { dry = false, person = null, log = console.log } = {}) {
  const list = merge(problems), out = { filed: [], known: [], lines: [] }
  if (!list.length) return out
  const { data: open, error } = await db.from('bug_reports').select('description').eq('status', 'new').like('description', `${MARK}%`)
  if (error) throw new Error(`bug list: ${scrub(error.message)}`)
  const folder = dry ? join(RUNS, 'shots') : join(VAULT, 'media/robot', today())
  let mine = null
  for (const p of list) {
    if (open.some(o => o.description.startsWith(`${MARK}${p.key}:`))) { out.known.push(p.key); log(`  known   ${p.key}`); continue }
    if (p.pic) { mkdirSync(folder, { recursive: true }); const f = `${plain(p.key.replace(/[:/]/g, ' ')) || 'failure'}.jpg`; writeFileSync(join(folder, f), p.pic); p.shot = dry ? `.robot/shots/${f}` : `media/robot/${today()}/${f}` }
    const text = `${MARK}${p.key}: ${sentence(p)}${p.shot ? ` Picture: ${p.shot}` : ''}`
    out.lines.push(text); log(`  ${dry ? 'would file' : 'FILED  '} ${text}`)
    if (dry) continue
    if (!mine) { person ||= await make(run, 'empty', { as: 'reporter' }); mine = asPerson(await signIn(run, person)) }
    const { data: row, error: no } = await mine.from('bug_reports').insert({ reporter_id: person.id, description: text, page_url: p.page ? HOME + p.page : HOME }).select('id').single()
    if (no) throw new Error(`file a failure: ${scrub(no.message)}`)
    const { data: kept, error: bad } = await db.from('bug_reports').update({ reporter_id: TEST_AGENT }).eq('id', row.id).eq('reporter_id', person.id).select('id')
    if (bad || kept.length !== 1) throw new Error(`keep a failure: ${scrub(bad?.message || 'it did not move')}`)
    out.filed.push(row.id)
  }
  return out
}
