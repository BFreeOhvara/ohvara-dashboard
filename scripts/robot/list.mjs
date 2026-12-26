// P1248: the robot's bug list, a note in the vault. One plain line per bug: "- [ ] Dec 26: A Team Leader on a phone ... %%key%%", with a key for
// every page it's on. Obsidian hides what's between the %% marks. The same trouble is never added twice. Raven ticks a line once it's queued; it goes to Fixed when a full
// night no longer finds it. It's in the vault because the copy is wiped whenever it's made fresh, and the robot never touches live's bug list.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const VAULT = process.env.ROBOT_VAULT || 'C:/Users/freem/obsidian-mind'
export const LIST = join(VAULT, 'brain/ohvara/Robot Bugs.md')
export const hasVault = () => existsSync(VAULT)   // a builder in the cloud has none
export const day = (o = {}) => new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', ...o })
export const folder = () => `media/robot/${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}`

const START = () => `---
date: ${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}
description: "What the robot tester found broken on the test copy and nobody has fixed yet: one plain line each, with a picture. Raven turns them into prompts. The robot writes here by itself."
tags:
  - ohvara
  - brain
status: active
---
# Robot Bugs

The robot tester uses Ohvara like a person every night at 3 AM on the [[Test Copy P1259]], and after each prompt. What broke is here. How it works and how to run it: [[Robot Tester P1248]].

**Raven:** turn a line into a prompt, then tick it and add the number after the picture, like "→ 1270". A ticked line stays quiet. When a full night no longer finds it, the robot moves it to Fixed by itself. If it breaks again later, it comes back as a new line. If something is meant to be that way, tick it and say so.

## Broken


## Fixed


## Last runs

`
const keysOf = l => [...l.matchAll(/%%(.+?)%%/g)].map(m => m[1])
const meant = l => /^- \[x\]/i.test(l) && !/→\s*\D{0,3}\d{3}/.test(l)   // ticked without a prompt's number: it's supposed to be that way
const part = (s, name) => { const a = s.indexOf(`\n## ${name}\n`) + name.length + 5; if (a < name.length + 5) throw new Error(`Robot Bugs has no "${name}" part any more`); const b = s.indexOf('\n## ', a); return [a, b < 0 ? s.length : b] }
const lines = (s, name) => s.slice(...part(s, name)).split('\n').filter(l => l.trim())
const put = (s, name, list) => { const [a, b] = part(s, name); return `${s.slice(0, a)}\n${list.join('\n')}\n${s.slice(b)}` }
const load = () => existsSync(LIST) ? readFileSync(LIST, 'utf8').replace(/\r\n/g, '\n') : START()
// Written beside it and swapped in, so nobody ever reads half a note. Read again right before, so a line Raven just changed isn't lost.
function keep(change) { const s = change(load()); mkdirSync(dirname(LIST), { recursive: true }); writeFileSync(`${LIST}.tmp`, s)
  for (let n = 1; ; n++) { try { return renameSync(`${LIST}.tmp`, LIST) } catch (e) { if (n === 20) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250) } }   // another program can be holding it for a moment
}

// 'known' = it's on the list, 'back' = it was fixed once, 'new'
export function known(key) { const s = load(); return lines(s, 'Broken').some(l => keysOf(l).includes(key)) ? 'known' : lines(s, 'Fixed').some(l => keysOf(l).includes(key)) ? 'back' : 'new' }
export function add(list) { keep(s => { const now = lines(s, 'Broken'), have = new Set(now.flatMap(keysOf)); return put(s, 'Broken', [...now, ...list.filter(l => !keysOf(l).every(k => have.has(k)))]) }) }

// After a night: bad = every key a full run found, unseen(key) = whether that place couldn't be checked. What a full run looked for and no longer
// finds is fixed (nothing given = it wasn't a full run). Then one line about the run; the newest 14 stay. Gives back how many were fixed.
export function closeNight(said, { bad, unseen = () => false } = {}) {
  let fixed = 0
  if (!hasVault()) return fixed
  keep(s => {
    if (bad) {
      const now = lines(s, 'Broken'), over = now.filter(l => keysOf(l).length && !meant(l) && keysOf(l).every(k => !bad.has(k) && !unseen(k))); fixed = over.length
      if (fixed) s = put(put(s, 'Broken', now.filter(l => !over.includes(l))), 'Fixed', [...over.map(l => l.replace(/^- \[.\] /, `- [x] Fixed ${day()}. Found `)), ...lines(s, 'Fixed')].slice(0, 60))
    }
    return put(s, 'Last runs', [`- ${day({ hour: 'numeric', minute: '2-digit' })}: ${said}${fixed ? ` ${fixed} fixed since.` : ''}`, ...lines(s, 'Last runs')].slice(0, 14))
  })
  return fixed
}
