// P1248: turns what went wrong in a run into lines on the bug list (list.mjs), with one picture each in the vault.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, RUNS, address, crashKey, db, merge, plain, scrub, sentence } from './lib.mjs'
import { VAULT, add, day, folder, hasVault, known } from './list.mjs'

// The portal writes its own "[Automatic]" line when a page crashes for a signed-in person. A robot's are read here as failures;
// the lines themselves go away with the robot.
export async function crashLines(run) {
  const ids = run.people.map(p => p.id)
  if (!ids.length) return []
  const { data, error } = await db.from('bug_reports').select('reporter_id, description, page_url').in('reporter_id', ids).like('description', '[Automatic]%')
  if (error) throw new Error(`crash lines: ${scrub(error.message)}`)
  return data.map(r => {
    const saw = scrub((/ran into a problem": ([^\n]*)/.exec(r.description) || [, r.description])[1]), at = address(r.page_url || HOME)
    return { key: crashKey(at, saw), kind: 'crash', why: saw, who: run.people.find(p => p.id === r.reporter_id)?.kind || '', size: '', theme: '', page: at, did: `opened ${at}`, saw: `This page ran into a problem (${saw})` }
  })
}

// Returns { filed: [], known: [] }. dry: nothing is written on the list; pictures go to .robot/shots. mixed: the copy had a builder's change on it.
export async function report(problems, { dry = false, mixed = false, log = console.log } = {}) {
  if (!dry && !hasVault()) { dry = true; log('  This computer has no vault, so nothing goes on the bug list. It is only said here.') }
  const out = { filed: [], known: [] }, at = dry ? join(RUNS, 'shots') : join(VAULT, folder()), fresh = []
  for (const all of merge(problems)) {
    const was = Object.fromEntries(all.map(p => [p.key, known(p.key)])), news = all.filter(p => was[p.key] !== 'known'), keys = [...new Set(news.map(p => p.key))], key = keys[0]
    if (!key) { out.known.push(all[0].key); log(`  on the list already: ${sentence(all)}`); continue }
    const shot = news.find(p => p.pic)?.pic, pic = shot && `${plain(key.replace(/[:/]/g, ' ')) || 'failure'}.jpg`
    if (pic) { mkdirSync(at, { recursive: true }); writeFileSync(join(at, pic), shot) }
    const line = `${day()}: ${was[key] === 'back' ? 'It came back. ' : ''}${sentence(news)}${news.length < all.length ? ' The same trouble is on this list for another page.' : ''}${mixed ? " A builder's change was on the copy." : ''}`
    log(`  ${dry ? 'would add' : 'ADDED    '} ${line}${pic ? ` (${dry ? '.robot/shots' : folder()}/${pic})` : ''}`)
    fresh.push(`- [ ] ${line}${pic ? ` ![[${folder()}/${pic}|240]]` : ''} ${keys.map(k => `%%${k}%%`).join(' ')}`); out.filed.push(key)
  }
  if (!dry && fresh.length) add(fresh)
  return out
}
