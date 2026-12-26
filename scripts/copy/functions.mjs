// P1259: puts server functions on the copy, each with caught.ts in front so nothing it sends can leave.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { COPY, LIVE, cli, json } from './db.mjs'

const REPO = fileURLToPath(new URL('../../supabase/functions/', import.meta.url))
const CAUGHT = readFileSync(new URL('./caught.ts', import.meta.url), 'utf8')
export const deployed = async ref => json(await cli(['functions', 'list', `--remote=${ref}`, '--output-format', 'json'])).functions.map(f => ({ name: f.slug, open: !f.verify_jwt, at: f.updated_at }))

// from: 'live' = exactly what live runs now (used by a rebuild). 'here' = this folder's supabase/functions (a builder's own change).
// ready: something to wait for before they go up.
// own: a function that belongs to the copy alone and isn't in supabase/functions (P1269's front door), from its own folder.
// open: the ones live doesn't have yet answer without a sign-in, like deploying with --no-verify-jwt. The rest copy live.
export async function putFunctions({ names = [], from = 'here', open = false, own = null, ready = null, say = console.log } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'copy-fn-')), dir = join(work, 'supabase', 'functions')
  try {
    mkdirSync(dir, { recursive: true })
    const [live] = await Promise.all([deployed(LIVE), from === 'live' && cli(['functions', 'download', `--remote=${LIVE}`, '--use-api', '--workdir', `"${work}"`])])
    if (from !== 'live') cpSync(REPO, dir, { recursive: true, filter: f => !/\.test\.ts$/.test(f) })
    if (own) cpSync(fileURLToPath(own), join(dir, names[0]), { recursive: true, filter: f => !/\.html$/.test(f) })
    const here = readdirSync(dir).filter(f => f !== '_shared' && existsSync(join(dir, f, 'index.ts')))
    const want = names.length ? names : here.filter(f => live.some(l => l.name === f)), missing = want.filter(n => !here.includes(n))
    if (!want.length) throw new Error('No functions to put up. Without names the tool would send everything in the folder as it is, uncaught')
    if (missing.length) throw new Error(`No such function here: ${missing.join(', ')}`)
    const walk = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : join(d, f))
    for (const f of walk(dir)) if (/\.(ts|js|json)$/.test(f)) { const s = readFileSync(f, 'utf8'); if (s.includes(LIVE)) writeFileSync(f, s.replaceAll(LIVE, COPY)) }   // live's address becomes the copy's
    for (const f of here) {
      if (!want.includes(f)) continue   // left in the folder: some functions borrow a file from another one's
      renameSync(join(dir, f, 'index.ts'), join(dir, f, 'index.live.ts'))
      writeFileSync(join(dir, f, 'caught.ts'), CAUGHT.replace('__FN__', f))
      writeFileSync(join(dir, f, 'index.ts'), "import './caught.ts'\nimport './index.live.ts'\n")
    }
    writeFileSync(join(work, 'supabase', 'config.toml'), `project_id = "copy"\n${want.map(f => `[functions.${f}]\nverify_jwt = ${!(live.find(l => l.name === f)?.open ?? open)}\n`).join('')}`)
    say(`Putting ${want.length} functions on the copy...`)
    await ready; await cli(['functions', 'deploy', ...want, `--remote=${COPY}`, '--use-api', '--jobs', '8', '--yes', '--workdir', `"${work}"`])
    return want
  } finally { rmSync(work, { recursive: true, force: true }) }
}
