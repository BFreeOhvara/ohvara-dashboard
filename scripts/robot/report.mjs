// P1248: a failure becomes one plain line on the robot's bug list in the vault (brain/ohvara/Robot Bugs.md) with one picture. The same trouble is
// never added twice. Raven ticks a line once it's queued; the robot moves it to Fixed when a full night no longer finds it.
// The list is in the vault because the copy is wiped whenever it's made fresh, and the robot never touches live's bug list.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, RUNS, address, db, plain, scrub } from './lib.mjs'

const VAULT = process.env.ROBOT_VAULT || 'C:/Users/freem/obsidian-mind'
export const LIST = join(VAULT, 'brain/ohvara/Robot Bugs.md')
const WHO = { empty: 'A new agent with nothing in it', full: 'An agent with leads and clients', leader: 'A Team Leader', recruit: 'A recruit', va: 'A VA', admin: 'An admin', 'signed out': 'Someone signed out' }
const day = (o = {}) => new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', ...o })
const where = p => [p.size && `on a ${p.size}`, p.theme === 'dark' && 'in dark mode'].filter(Boolean).join(' ')
const stop = s => /[.!?"”]$/.test(s) ? s : `${s}.`

// The same trouble in several places is one failure: the first one speaks, the others are named after it.
export function merge(problems) {
  const by = new Map()
  for (const p of problems) {
    const have = by.get(p.key)
    if (!have) by.set(p.key, Object.assign(Object.create(Object.getPrototypeOf(p), Object.getOwnPropertyDescriptors(p)), { also: [] }))
    else { const w = `${WHO[p.who] || p.who} ${where(p)}`.trim(); if (w !== `${WHO[have.who] || have.who} ${where(have)}`.trim() && !have.also.includes(w)) have.also.push(w); if (!have.pic && p.pic) Object.defineProperty(have, 'pic', { value: p.pic, configurable: true }) }
  }
  return [...by.values()]
}
export const sentence = p => stop(`${WHO[p.who] || 'The robot'} ${where(p)} ${p.did} and saw: ${p.saw}`.replace(/\s+/g, ' ').replace(/[|%]{2,}/g, ' ')) + (p.also?.length ? ` Also: ${p.also.slice(0, 6).map(s => s[0].toLowerCase() + s.slice(1)).join('; ')}.` : '')

// The portal writes its own "[Automatic]" line when a page crashes for a signed-in person. A robot's are read here as failures;
// the lines themselves go away with the robot.
export async function crashLines(run) {
  const ids = run.people.map(p => p.id)
  if (!ids.length) return []
  const { data, error } = await db.from('bug_reports').select('reporter_id, description, page_url').in('reporter_id', ids).like('description', '[Automatic]%')
  if (error) throw new Error(`crash lines: ${scrub(error.message)}`)
  return data.map(r => {
    const saw = scrub((/ran into a problem": ([^\n]*)/.exec(r.description) || [, r.description])[1]), at = address(r.page_url || HOME)
    return { key: `crash ${at} ${plain(saw)}`, who: run.people.find(p => p.id === r.reporter_id)?.as || '', size: '', theme: '', page: at, did: `opened ${at}`, saw: `This page ran into a problem (${saw})`, shot: null }
  })
}

// ── the list ── one line each: "- [ ] Dec 26: A Team Leader on a phone ... %%key%%". Obsidian hides what's between the %% marks.
const START = `---
date: ${new Date().toISOString().slice(0, 10)}
description: "What the robot tester found broken on the test copy and nobody has fixed yet: one plain line each, with a picture. Raven turns them into prompts. The robot writes here by itself."
tags:
  - ohvara
  - brain
status: active
---
# Robot Bugs

The robot tester uses Ohvara like a person every night at 3 AM on the [[Test Copy P1259]] and after each prompt. What broke is here. How it works and how to run it: [[Robot Tester P1248]].

**Raven:** turn a line into a prompt, then tick it and add the number at the end, like "→ 1270". A ticked line stays quiet. When a full night no longer finds it, the robot moves it to Fixed by itself. If it breaks again later, it comes back as a new line. If something is meant to be that way, tick it and say so.

## Broken


## Fixed


## Last runs

`
const KEY = /%%(.+?)%%\s*$/
const part = (s, name) => { const a = s.indexOf(`## ${name}\n`) + name.length + 4, b = s.indexOf('\n## ', a); return [a, b < 0 ? s.length : b] }
const lines = (s, name) => s.slice(...part(s, name)).split('\n').filter(l => l.trim())
const put = (s, name, list) => { const [a, b] = part(s, name); return `${s.slice(0, a)}\n${list.join('\n')}\n${s.slice(b)}` }
const load = () => existsSync(LIST) ? readFileSync(LIST, 'utf8').replace(/\r\n/g, '\n') : START
// Written beside it and swapped in, so nobody ever reads half a note. Read again right before, so a line Raven just changed isn't lost.
function keep(change) { const s = change(load()); mkdirSync(join(VAULT, 'brain/ohvara'), { recursive: true }); writeFileSync(`${LIST}.tmp`, s); renameSync(`${LIST}.tmp`, LIST) }

// Returns { filed: [], known: [] }. dry: nothing is written on the list; pictures go to .robot/shots.
export async function report(problems, { dry = false, log = console.log } = {}) {
  const list = merge(problems), out = { filed: [], known: [] }
  if (!list.length) return out
  const have = new Set(lines(load(), 'Broken').map(l => KEY.exec(l)?.[1]).filter(Boolean)), before = new Set(lines(load(), 'Fixed').map(l => KEY.exec(l)?.[1]).filter(Boolean))
  const folder = `media/robot/${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}`, at = dry ? join(RUNS, 'shots') : join(VAULT, folder), add = []
  for (const p of list) {
    if (have.has(p.key)) { out.known.push(p.key); log(`  known   ${p.key}`); continue }
    if (p.pic) { mkdirSync(at, { recursive: true }); p.shot = `${plain(p.key.replace(/[:/]/g, ' ')) || 'failure'}.jpg`; writeFileSync(join(at, p.shot), p.pic) }
    const line = `- [ ] ${day()}: ${before.has(p.key) ? 'It came back. ' : ''}${sentence(p)}`
    log(`  ${dry ? 'would add' : 'ADDED    '} ${line.slice(6)}${p.shot ? ` (${dry ? '.robot/shots' : folder}/${p.shot})` : ''}`)
    add.push(`${line}${p.shot ? ` ![[${folder}/${p.shot}|240]]` : ''} %%${p.key}%%`); out.filed.push(p.key)
  }
  if (!dry && add.length) keep(s => { const now = lines(s, 'Broken'), keys = new Set(now.map(l => KEY.exec(l)?.[1])); return put(s, 'Broken', [...now, ...add.filter(l => !keys.has(KEY.exec(l)[1]))]) })
  return out
}

// After a full run: what it no longer finds is fixed. bad = every key it did find. Then one line about the run; the newest 14 stay.
export function closeRun(said, { bad = null } = {}) {
  let fixed = 0
  keep(s => {
    if (bad) {
      const now = lines(s, 'Broken'), gone = now.filter(l => { const k = KEY.exec(l)?.[1]; return k && !bad.has(k) }); fixed = gone.length
      if (gone.length) s = put(put(s, 'Broken', now.filter(l => !gone.includes(l))), 'Fixed', [...gone.map(l => l.replace(/^- \[.\] /, `- [x] Fixed ${day()}. Found `)), ...lines(s, 'Fixed')].slice(0, 60))
    }
    return put(s, 'Last runs', [`- ${day({ hour: 'numeric', minute: '2-digit' })}: ${said}${fixed ? ` ${fixed} fixed since.` : ''}`, ...lines(s, 'Last runs')].slice(0, 14))
  })
  return fixed
}
