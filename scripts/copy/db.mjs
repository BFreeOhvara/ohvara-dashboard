// P1259: which Ohvara a script is about to touch, and how to talk to it.
//   LIVE  the database Ohvara's agents use. From here it can only be read.
//   COPY  the test copy: same tables, rules and functions, made-up people only. Everything heavy runs here.
// The answer comes from the address or key a script is about to use, never from a setting someone can forget.
import { spawn } from 'node:child_process'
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

// The Supabase tool this computer is signed in to. No key is read, printed or stored.
export const cli = (args, { ms = 280e3 } = {}) => new Promise((ok, no) => {
  const p = spawn('npx', ['supabase', ...args, '--agent', 'yes'], { shell: true, windowsHide: true }), said = { stdout: '', stderr: '' }
  // p is only the shell on Windows, so everything it started is stopped with it, and nobody waits for that
  const late = setTimeout(() => { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill(); no(new Error(`${said.stderr} no answer after ${ms / 1000} seconds`.trim())) }, ms)
  for (const k of ['stdout', 'stderr']) p[k].setEncoding('utf8').on('data', d => said[k] += d)
  p.on('error', no); p.on('close', code => { clearTimeout(late); if (code === 0) ok(said.stdout); else no(new Error(`${said.stderr}${said.stdout}`.trim().slice(-900) || 'no answer')) })
})
export const json = s => JSON.parse(s.slice(s.search(/[[{]/), Math.max(s.lastIndexOf('}'), s.lastIndexOf(']')) + 1))

// The rows in an answer, or null when it isn't one we know. Never "no rows" by mistake.
export const rowsIn = out => { try { const j = json(out); return Array.isArray(j) ? j : Array.isArray(j.rows) ? j.rows : null } catch { return null } }
// Gives back the last rows that came out, so when several statements go in at once, end with one that always answers with a row.
export async function sql(ref, text, { write = false, ms = 170e3 } = {}) {
  if (write) onlyOnCopy('Changing a database from here', ref)
  const dir = mkdtempSync(join(tmpdir(), 'copy-')), file = join(dir, 'q.sql')
  try {
    writeFileSync(file, text)
    const out = await cli(['db', 'query', `--remote=${ref}`, write ? '--yes' : '--read-only', '-f', `"${file}"`, '-o', 'json'], { ms }), rows = rowsIn(out)
    if (!rows) throw new Error(`The Supabase tool answered in a way this script can't read: ${out.slice(0, 200)}`)
    return rows
  } catch (x) {
    const e = new Error(/"message":"(?:Failed to run sql query: )?((?:[^"\\]|\\.)*)"/.exec(x.message)?.[1].replaceAll('\\n', '\n').replaceAll('\\"', '"') || x.message)
    e.asleep = /paused|inactive|not.*(active|running)|connection (refused|terminated)/i.test(x.message)
    throw e
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
export const read = (ref, text, o) => sql(ref, text, o)
export const change = (text, o) => sql(COPY, text, { ...o, write: true })
// The database remembers every query it ever ran, word for word. After a fresh start or a day of testing that's thousands of long ones, and this small
// machine chokes on them: on Dec 25, 2026 emptying the list took a plain question from 16 seconds to 3. Nobody needs the list on the copy.
export const forgetQueries = () => change('select extensions.pg_stat_statements_reset()').catch(() => {})
export const q = v => v == null ? 'null' : `'${String(v).replaceAll("'", "''")}'`

// The copy's own two keys, asked for when a script starts, held in memory and never written down. Only ever the copy's.
let held
export const keys = () => held ??= (async () => {
  const list = Object.values(json(await cli(['projects', 'api-keys', `--remote=${COPY}`, '--output-format', 'json'], { ms: 60e3 }).catch(() => { throw new Error("Couldn't ask Supabase for the copy's keys. Is this computer signed in to the Supabase tool?") }))).find(Array.isArray), key = n => list.find(k => k.name === n)?.api_key
  const k = { url: COPY_URL, anon: key('anon'), service: key('service_role') }
  onlyOnCopy('The test tools', k.anon, k.service)
  return k
})()
