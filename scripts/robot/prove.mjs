// P1248: does the robot catch the bugs Brayden hit himself? Each one is put back on a throwaway copy of the code in .robot/prove (gone
// afterwards), and the robot's own command runs on the broken code and on a good one.
//   node scripts/robot/prove.mjs [athena,recruit,book,panel]      no names = all four. Exit code 0 only if every one is caught.
// "Good copy passes" = it doesn't say that bug there. Something else that's really wrong with the portal is still said.
// Every check is index.mjs --dry with its own robots, on the test copy like always. Nothing broken is ever put online, not even there:
//   book, panel      the pages, shown a portal built from the broken code (--dist)
//   recruit, athena  the "send" and "athena" jobs, while standin.mjs answers that one server function on this computer with the broken code
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { COPY, LIVE, keys } from '../copy/db.mjs'
import { RUNS, scrub } from './lib.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), PLACE = join(RUNS, 'prove')
const page = (kind, at) => ['--pages', at, '--kinds', kind, '--sizes', 'computer', '--themes', 'light']
// Each bug as it was: the file, the words now, the words then. looks: how the robot must say it.
const BUGS = {
  athena: { name: 'Athena fails for Team Leaders (too many strict tools)', fn: 'athena', args: ['--jobs', 'athena', '--sizes', 'computer'], looks: /^A Team Leader .*asked Athena.*broken on my end/i, edits: [['supabase/functions/athena/tools.js',
    'export const sent = f => toolsFor(f).map(t => (STRICT.includes(t.name) ? { ...t, strict: true } : t))',
    "const LOOSE = ['start_calling', 'invite_agent', 'numbers', 'preference']; export const sent = f => toolsFor(f).map(t => (LOOSE.includes(t.name) ? t : { ...t, strict: true }))"]] },
  recruit: { name: 'No recruit can get an account', fn: 'recruit-path', every: true, args: ['--jobs', 'send', '--sizes', 'computer'], looks: /recruit.*saw:/i, edits: [['supabase/functions/recruit-path/core.js',
    "const { error: pending } = await service.from('pending_signups').upsert({ email: clean, role: 'recruit', created_at: new Date().toISOString() })",
    'const pending = null']] },
  book: { name: 'Book a call crashes with nobody to book', args: page('empty', '/agent'), looks: /pressed "Book a call" and saw: .*(ran into a problem|error in the page)/i, edits: [['src/template/TemplateFrame.jsx', '(forFul || who) && <Field label="Who">', '<Field label="Who">'], ['src/template/TemplateFrame.jsx', 'value={who?.ref}', 'value={who.ref}']] },
  panel: { name: "Marcus's panel crashes when a recruit hasn't shared yet", args: page('leader', '/agent/team'), looks: /(has not agreed to share|"Robot \w+[^"]*") and saw: .*(error in (the page|one part)|part of the page failed)/i, edits: [['src/lib/path1234.js', 'eternaRows = (info, mine) =>', 'eternaRows = (info = {}, mine = {}) =>'], ['src/lib/path1234.js', '(from ? mine : info)?.[k]', '(from ? mine : info)[k]']] },
}

// ── copies ──
const PARTS = ['src', 'public', 'supabase', 'index.html', 'package.json', 'vite.config.js', 'tailwind.config.js', 'postcss.config.js']
function copy(name, edits = []) {
  const to = join(PLACE, name)
  rmSync(to, { recursive: true, force: true }); mkdirSync(join(to, 'scripts'), { recursive: true })
  for (const p of PARTS) cpSync(join(ROOT, p), join(to, p), { recursive: true })
  for (const f of readdirSync(join(ROOT, 'scripts')).filter(f => /\.(mjs|js)$/.test(f))) cpSync(join(ROOT, 'scripts', f), join(to, 'scripts', f))
  // On Windows git writes these files with other line endings, and some migrations compare their own text
  for (const f of readdirSync(join(to, 'supabase/migrations')).filter(f => f.endsWith('.sql'))) { const p = join(to, 'supabase/migrations', f); writeFileSync(p, readFileSync(p, 'utf8').replace(/\r\n/g, '\n')) }
  for (const [file, now, then] of edits) {
    const p = join(to, file), s = readFileSync(p, 'utf8')
    if (s.split(now).length !== 2) throw new Error(`The bug can't be put back: ${file} has changed (looked for "${now.slice(0, 50)}")`)
    writeFileSync(p, s.replace(now, () => then))
  }
  return to
}
// Runs a node program and hears it out. The robot is never killed half way: it has its own time limit and cleans up after itself.
const run = (args, { cwd = ROOT, env = {} } = {}) => new Promise(ok => {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env } }); let out = ''
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
  p.on('close', code => ok({ code, out }))
})
// The same portal `npm run copy -- portal` makes: it talks to the copy, and nothing in it points at live.
async function build(dir) {
  const { url, anon } = await keys(), out = join(dir, 'dist')
  const r = await run([join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: dir, env: { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon, OTA_VERSION: '0.0.0-robot' } })
  if (r.code || !existsSync(join(out, 'index.html'))) throw new Error(`The copy didn't build: ${scrub(r.out).slice(-400)}`)
  for (const f of readdirSync(out, { recursive: true }).filter(f => /\.(js|html|json|css)$/.test(f)).map(f => join(out, f))) { const s = readFileSync(f, 'utf8'); if (s.includes(LIVE)) writeFileSync(f, s.replaceAll(`https://${LIVE}.supabase.co`, '').replaceAll(LIVE, COPY)) }
}

// ── the robot's own command, pointed at a copy ── ROBOT_CODE and ROBOT_STANDIN: see standin.mjs. ROBOT_VAULT: an empty place, so a bug
// that happens to be on the bug list already is still said out loud.
const ROBOT = join(ROOT, 'scripts/robot/index.mjs'), STANDIN = pathToFileURL(join(ROOT, 'scripts/robot/standin.mjs')).href
async function robot(bug, copy) {
  const dir = join(PLACE, copy), env = { ROBOT_VAULT: join(PLACE, 'vault'), ...(bug.fn && { ROBOT_CODE: dir }), ...(bug.every && { ROBOT_STANDIN: bug.fn }) }
  const r = await run([...(bug.every ? ['--import', STANDIN] : []), ROBOT, ...bug.args, '--dry', ...(bug.fn ? [] : ['--dist', join(dir, 'dist')])], { env })
  const said = r.out.split(/\r?\n/).map(l => /^ {2}would add +(?:\w+ \d+: )?(.*)/.exec(l)?.[1]).filter(Boolean).map(scrub)
  writeFileSync(join(RUNS, `prove-${copy}-${bug.key}.log`), r.out)
  return { code: r.code, said, clean: /^Taken away:/m.test(r.out) && !/NOT CLEAN/.test(r.out), broke: /The robot itself broke: (.*)/.exec(r.out)?.[1] }
}

// ── go ──
const names = process.argv[2]?.split(',') || Object.keys(BUGS)
for (const n of names) if (!BUGS[n]) { console.error(`No bug called "${n}". There is: ${Object.keys(BUGS).join(', ')}`); process.exit(2) }
const rows = []
try {
  copy('good'); for (const n of names) { BUGS[n].key = n; copy(n, BUGS[n].edits) }
  const screens = names.filter(n => !BUGS[n].fn)
  if (screens.length) await Promise.all([...screens, 'good'].map(d => build(join(PLACE, d))))
  // one robot at a time, like always
  for (const n of names) {
    const b = BUGS[n], bad = await robot(b, n), good = await robot(b, 'good'), hit = bad.said.find(s => b.looks.test(s))
    rows.push({ bug: b.name, caught: hit ? 'yes' : 'NO', said: hit || bad.broke || bad.said[0] || 'nothing', others: bad.said.length - !!hit, good: !good.broke && !good.said.some(s => b.looks.test(s)) ? 'yes' : 'NO', goodSaid: good.broke || (good.said.length ? `it does say: ${good.said.join(' ')}` : ''), clean: bad.clean && good.clean })
    console.log(`done: ${n}`)
  }
} catch (e) { console.log(`The proof itself broke: ${scrub(e.message)}`); process.exitCode = 1 }
finally { rmSync(PLACE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
console.log('\n| Bug put back | Caught | What the robot said | Good copy passes |\n|---|---|---|---|')
for (const r of rows) console.log(`| ${r.bug} | ${r.caught} | ${r.said.replace(/\|/g, '/').slice(0, 330)}${r.others ? ` (and ${r.others} more)` : ''} | ${r.good}${r.goodSaid && `, ${r.goodSaid.replace(/\|/g, '/').slice(0, 260)}`}${r.clean ? '' : ' (NOT CLEAN)'} |`)
if (rows.length !== names.length || rows.some(r => r.caught !== 'yes' || r.good !== 'yes' || !r.clean)) process.exitCode = 1
