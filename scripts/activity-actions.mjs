// P1231 — every action the app can take: database functions a signed-in person can call that change something, edge
// functions, and tables the app writes to directly. The Activity test reads this list: each one needs a decision in
// scripts/activity-decisions.mjs. Run it by hand to see what has none: node scripts/activity-actions.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WRITES = /\b(insert\s+into|delete\s+from|update\s+(?:only\s+)?(?:public\.)?[a-z_]+(?:\s+(?:as\s+)?[a-z_]+)?\s+set)\b/i

const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
let read = null
const pages = () => (read ||= walk(join(ROOT, 'src')).filter(x => /\.jsx?$/.test(x) && !/\.test\.js$/.test(x)).map(p => readFileSync(p, 'utf8')))
function databaseActions() {
  const dir = join(ROOT, 'supabase/migrations')
  const body = new Map(); const open = new Set()
  for (const f of readdirSync(dir).filter(x => x.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, f), 'utf8').replace(/--[^\n]*/g, '')
    // in file order: a function's words, then who may call it
    const re = /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z0-9_]+)\s*\([\s\S]*?as\s+(\$[a-z_]*\$)([\s\S]*?)\2|drop\s+function\s+(?:if\s+exists\s+)?(?:public\.)?([a-z0-9_]+)|(grant|revoke)\s+(?:execute|all)\s+on\s+function\s+([\s\S]*?)\s+(?:to|from)\s+([a-z_,\s]+);/gi
    for (const m of sql.matchAll(re)) {
      if (m[1]) body.set(m[1].toLowerCase(), m[3])
      else if (m[4]) { body.delete(m[4].toLowerCase()); open.delete(m[4].toLowerCase()) }
      else if (/\bauthenticated\b/i.test(m[7])) for (const [, n] of m[6].matchAll(/(?:public\.)?([a-z0-9_]+)\s*\(/gi)) open[m[5].toLowerCase() === 'grant' ? 'add' : 'delete'](n.toLowerCase())
    }
  }
  const writes = new Set([...body].filter(([, b]) => WRITES.test(b)).map(([n]) => n))
  const calls = new Map([...body].map(([n, b]) => [n, new Set([...b.matchAll(/\b([a-z0-9_]+)\s*\(/gi)].map(m => m[1].toLowerCase()).filter(x => x !== n && body.has(x)))]))
  for (let more = true; more;) { more = false; for (const [n, c] of calls) if (!writes.has(n) && [...c].some(x => writes.has(x))) { writes.add(n); more = true } }
  // Some migrations grant in a loop, so whatever a page calls by name counts too.
  for (const t of pages()) for (const m of t.matchAll(/\brpc\(\s*(?:[a-z.]+\s*,\s*)?['"]([a-z0-9_]+)['"]/gi)) open.add(m[1])
  return [...open].filter(n => writes.has(n)).sort()
}
function tableWrites() {
  const out = new Set()
  for (const t of pages()) {
    for (const m of t.matchAll(/\.from\(\s*['"]([a-z0-9_]+)['"]\s*\)\s*\.(insert|update|upsert|delete)\b/g)) out.add(`table ${m[1]}.${m[2]}`)
  }
  return [...out].sort()
}
export const actions = () => [
  ...databaseActions(),
  ...readdirSync(join(ROOT, 'supabase/functions')).filter(n => n !== '_shared' && statSync(join(ROOT, 'supabase/functions', n)).isDirectory()).map(n => `edge ${n}`).sort(),
  ...tableWrites(),
]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { DECIDED } = await import('./activity-decisions.mjs').catch(() => ({ DECIDED: {} }))
  const left = actions().filter(a => !(a in DECIDED))
  console.log(left.length ? `${left.length} with no Activity decision:\n${left.join('\n')}` : 'Every action has an Activity decision.')
}
