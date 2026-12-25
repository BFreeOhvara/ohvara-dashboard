// P1259: which Ohvara a script is about to touch, and how to talk to it.
//   LIVE  the database Ohvara's agents use. From here it can only be read.
//   COPY  the test copy: same tables, rules and functions, made-up people only. Everything heavy runs here.
// The answer comes from the address or key a script is about to use, never from a setting someone can forget.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const LIVE = 'jjextitmbptoaolacocs'
export const COPY = 'vypxkgwhhhsfdyehubnm'
export const COPY_URL = `https://${COPY}.supabase.co`

// An address, a database host or one of Supabase's long keys -> the project it belongs to, or '' when it can't tell.
export function refOf(target) {
  const s = String(target ?? '').trim()
  if (/^[a-z]{20}$/.test(s)) return s
  if (s.startsWith('eyJ')) { try { return JSON.parse(Buffer.from(s.split('.')[1], 'base64url')).ref || '' } catch { return '' } }
  let host = s, user = ''
  if (s.includes('://')) { try { const u = new URL(s); host = u.hostname; user = decodeURIComponent(u.username) } catch { return '' } }
  if (host.endsWith('.pooler.supabase.com')) return /^[\w-]+\.([a-z]{20})$/.exec(user)?.[1] ?? ''   // the shared line carries the project in its user name
  return /^(?:db\.)?([a-z]{20})\.(?:functions\.|storage\.)?supabase\.(?:co|in|net)$/.exec(host)?.[1] ?? ''
}

// Put this first in anything heavy: practice runs, the check of every account, the robot, load tests, big cleanups.
// Give it every address and key the script holds. One that isn't the copy, or that it can't place, stops the script before it starts.
export function onlyOnCopy(what, ...targets) {
  if (!targets.length) throw new Error(`${what}: say what it's connected to`)
  for (const t of targets) {
    const ref = refOf(t)
    if (ref !== COPY) throw new Error(`${what} only runs on the test copy. This one points at ${ref === LIVE ? 'LIVE Ohvara' : ref ? `another project (${ref})` : "something it can't place"}, so nothing ran.`)
  }
}

// Runs SQL through the Supabase tool this computer is signed in to, so no key is ever read, printed or stored. Gives back the last rows that came out,
// so when several statements go in at once, end with one that always answers with a row.
export function sql(ref, text, { write = false, ms = 170e3 } = {}) {
  if (write) onlyOnCopy('Changing a database from here', ref)
  const dir = mkdtempSync(join(tmpdir(), 'copy-')), file = join(dir, 'q.sql')
  try {
    writeFileSync(file, text)
    const r = spawnSync('npx', ['supabase', 'db', 'query', `--remote=${ref}`, write ? '--yes' : '--read-only', '-f', `"${file}"`, '-o', 'json'], { shell: true, encoding: 'utf8', timeout: ms, maxBuffer: 256e6, windowsHide: true })
    if (r.status === 0) { const m = /\{\s*"boundary"[\s\S]*\}/.exec(r.stdout); if (!m) return []; try { return JSON.parse(m[0]).rows ?? [] } catch { throw new Error(`The answer couldn't be read: ${m[0].slice(0, 300)}`) } }
    const said = `${r.stderr || ''}${r.stdout || ''}`
    const e = new Error(/"message":"(?:Failed to run sql query: )?((?:[^"\\]|\\.)*)"/.exec(said)?.[1].replaceAll('\\n', '\n').replaceAll('\\"', '"') || said.trim().slice(-600) || `no answer after ${ms / 1000} seconds`)
    e.asleep = /paused|inactive|not.*(active|running)|connection (refused|terminated)/i.test(said)
    throw e
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
export const read = (ref, text, o) => sql(ref, text, o)
export const change = (text, o) => sql(COPY, text, { ...o, write: true })
export const q = v => v == null ? 'null' : `'${String(v).replaceAll("'", "''")}'`

// The copy's own two keys, asked for when a script starts, held in memory and never written down. Only ever the copy's.
let held
export function keys() {
  if (held) return held
  const r = spawnSync('npx', ['supabase', 'projects', 'api-keys', `--remote=${COPY}`, '--output-format', 'json'], { shell: true, encoding: 'utf8', timeout: 60e3, windowsHide: true })
  if (r.status !== 0) throw new Error("Couldn't ask Supabase for the copy's keys. Is this computer signed in to the Supabase tool?")
  const list = Object.values(JSON.parse(r.stdout.slice(r.stdout.search(/[[{]/)))).find(Array.isArray), key = n => list.find(k => k.name === n)?.api_key
  held = { url: COPY_URL, anon: key('anon'), service: key('service_role') }
  onlyOnCopy('The test tools', held.anon, held.service)
  return held
}
