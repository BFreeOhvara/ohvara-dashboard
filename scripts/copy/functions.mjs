// P1259: puts server functions on the copy, each with caught.ts in front so nothing it sends can leave.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COPY, LIVE } from './db.mjs'

const REPO = fileURLToPath(new URL('../../supabase/functions/', import.meta.url))
const CAUGHT = readFileSync(new URL('./caught.ts', import.meta.url), 'utf8')
export const cli = (args, { ms = 280e3 } = {}) => {
  const r = spawnSync('npx', ['supabase', ...args], { shell: true, encoding: 'utf8', timeout: ms, maxBuffer: 64e6, windowsHide: true })
  if (r.status !== 0) throw new Error(`${r.stderr || ''}${r.stdout || ''}`.trim().slice(-900) || 'no answer')
  return r.stdout
}
const json = s => JSON.parse(s.slice(s.search(/[[{]/)))
export const deployed = ref => json(cli(['functions', 'list', `--remote=${ref}`, '--output-format', 'json'])).functions.map(f => ({ name: f.slug, open: !f.verify_jwt, at: f.updated_at }))

// from: 'live' = exactly what live runs now (used by a rebuild). 'here' = this folder's supabase/functions (a builder's own change).
export function putFunctions({ names = [], from = 'here', say = console.log } = {}) {
  const live = deployed(LIVE), work = mkdtempSync(join(tmpdir(), 'copy-fn-')), dir = join(work, 'supabase', 'functions')
  try {
    mkdirSync(dir, { recursive: true })
    if (from === 'live') cli(['functions', 'download', `--remote=${LIVE}`, '--use-api', '--workdir', `"${work}"`])
    else cpSync(REPO, dir, { recursive: true, filter: f => !/\.test\.ts$/.test(f) })
    const here = readdirSync(dir).filter(f => f !== '_shared' && existsSync(join(dir, f, 'index.ts')))
    const want = names.length ? names : here.filter(f => live.some(l => l.name === f)), missing = want.filter(n => !here.includes(n))
    if (missing.length) throw new Error(`No such function here: ${missing.join(', ')}`)
    const walk = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : join(d, f))
    for (const f of walk(dir)) if (/\.(ts|js|json)$/.test(f)) { const s = readFileSync(f, 'utf8'); if (s.includes(LIVE)) writeFileSync(f, s.replaceAll(LIVE, COPY)) }   // live's address becomes the copy's
    for (const f of here) {
      if (!want.includes(f)) { rmSync(join(dir, f), { recursive: true }); continue }
      renameSync(join(dir, f, 'index.ts'), join(dir, f, 'index.live.ts'))
      writeFileSync(join(dir, f, 'caught.ts'), CAUGHT.replace('__FN__', f))
      writeFileSync(join(dir, f, 'index.ts'), "import './caught.ts'\nimport './index.live.ts'\n")
    }
    writeFileSync(join(work, 'supabase', 'config.toml'), `project_id = "copy"\n${want.map(f => `[functions.${f}]\nverify_jwt = ${!(live.find(l => l.name === f)?.open ?? false)}\n`).join('')}`)
    say(`Putting ${want.length} functions on the copy...`)
    cli(['functions', 'deploy', ...want, `--remote=${COPY}`, '--use-api', '--jobs', '8', '--yes', '--workdir', `"${work}"`])
    return want
  } finally { rmSync(work, { recursive: true, force: true }) }
}
