// P1248: does the robot catch the bugs Brayden hit himself? Each one is put back on a throwaway copy in .robot/prove (gone afterwards),
// and the robot's own checks run on the broken copy and on a good one.
//   node scripts/robot/prove.mjs [athena,recruit,book,panel]      no names = all four. Exit code 0 only if every one is caught.
// Every check is the robot's own command (index.mjs --dry) with its own robot accounts; nothing broken is ever put online:
//   book, panel      the walk, shown a built copy of the portal instead of the live files (--dist)
//   recruit, athena  the "send" and "athena" jobs on the live portal, while standin.mjs answers that one server function from the copy's
//                    code on this computer. No email leaves and no AI is paid: standin.mjs has a pretend mailbox and a pretend AI.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RUNS, scrub } from './lib.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), PLACE = join(RUNS, 'prove')
// Each bug as it was: the file, the words now, the words then.
const BUGS = {
  athena: { name: 'Athena fails for Team Leaders (too many strict tools)', fn: 'athena', args: ['--jobs', 'athena'], looks: /^job athena .*A Team Leader.*broken on my end/i, edits: [['supabase/functions/athena/tools.js',
    'export const sent = f => toolsFor(f).map(t => (STRICT.includes(t.name) ? { ...t, strict: true } : t))',
    "export const sent = f => toolsFor(f).map(t => (['start_calling', 'invite_agent', 'numbers', 'preference'].includes(t.name) ? t : { ...t, strict: true }))"]] },
  recruit: { name: 'No recruit can get an account', fn: 'recruit-path', args: ['--jobs', 'send'], looks: /^job send .*(sent|copied)/i, edits: [['supabase/functions/recruit-path/core.js',
    "const { error: pending } = await service.from('pending_signups').upsert({ email: clean, role: 'recruit', created_at: new Date().toISOString() })",
    'const pending = null']] },
  book: { name: 'Book a call crashes with nobody to book', args: ['--walk', '--kinds', 'empty', '--pages', '/agent', '--sizes', 'computer', '--themes', 'light'], looks: /^crash .*Book a call/i, edits: [['src/template/TemplateFrame.jsx', '(forFul || who) && <Field label="Who">', '<Field label="Who">'], ['src/template/TemplateFrame.jsx', 'value={who?.ref}', 'value={who.ref}']] },
  panel: { name: "Marcus's panel crashes when a recruit hasn't shared yet", args: ['--walk', '--kinds', 'leader', '--pages', '/agent/team', '--sizes', 'computer', '--themes', 'light'], looks: /^(crash|part) .*has not agreed to share/i, edits: [['src/lib/path1234.js', '(from ? mine : info)?.[k]', '(from ? mine : info)[k]']] },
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
async function build(dir) {
  const env = Object.fromEntries(readFileSync(process.env.ROBOT_ENV || 'C:/Users/freem/ohvara-dashboard/.env.local', 'utf8').split(/\r?\n/).map(l => /^(VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY)=["']?(.*?)["']?$/.exec(l)).filter(Boolean).map(m => [m[1], m[2]]))
  const r = await run([join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: dir, env: { ...env, OTA_VERSION: '0.0.0-robot' } })
  if (r.code || !existsSync(join(dir, 'dist/index.html'))) throw new Error(`The copy didn't build: ${scrub(r.out).slice(-400)}`)
}

// ── the robot's own command, pointed at a copy ──
const ROBOT = join(ROOT, 'scripts/robot/index.mjs'), STANDIN = pathToFileURL(join(ROOT, 'scripts/robot/standin.mjs')).href
async function robot(bug, copy) {
  const dir = join(PLACE, copy)
  const r = bug.fn ? await run(['--import', STANDIN, ROBOT, ...bug.args, '--dry'], { env: { ROBOT_STANDIN: bug.fn, ROBOT_COPY: dir } }) : await run([ROBOT, ...bug.args, '--dry', '--dist', join(dir, 'dist')])
  const said = r.out.split(/\r?\n/).filter(l => /^ {2}(would file|known)/.test(l)).map(l => scrub(l).replace(/^(would file|known) +(\[Robot\] )?/, ''))
  writeFileSync(join(RUNS, `prove-${copy}-${bug.key}.log`), r.out)
  return { code: r.code, said, clean: /Nothing left in \d+ tables/.test(r.out), broke: /The robot itself broke: (.*)/.exec(r.out)?.[1] }
}

// ── go ──
const names = process.argv[2]?.split(',') || Object.keys(BUGS)
for (const n of names) if (!BUGS[n]) { console.error(`No bug called "${n}". There is: ${Object.keys(BUGS).join(', ')}`); process.exit(2) }
const rows = []
try {
  copy('good'); for (const n of names) { BUGS[n].key = n; copy(n, BUGS[n].edits) }
  const screens = names.filter(n => !BUGS[n].fn)
  if (screens.length) await Promise.all([...screens, 'good'].map(d => build(join(PLACE, d))))
  // one robot at a time: two windows is all the live database gets
  for (const n of names) {
    const b = BUGS[n], bad = await robot(b, n), good = await robot(b, 'good'), hit = bad.said.find(s => b.looks.test(s))
    rows.push({ bug: b.name, caught: hit ? 'yes' : 'NO', said: hit || bad.broke || bad.said[0] || 'nothing', others: bad.said.length - !!hit, good: good.code === 0 ? 'yes' : 'NO', goodSaid: good.said[0] || good.broke || '', clean: bad.clean && good.clean })
    console.log(`done: ${n}`)
  }
} catch (e) { console.log(`The proof itself broke: ${scrub(e.message)}`); process.exitCode = 1 }
finally { rmSync(PLACE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
console.log('\n| Bug put back | Caught | What the robot said | Good copy passes |\n|---|---|---|---|')
for (const r of rows) console.log(`| ${r.bug} | ${r.caught} | ${r.said.replace(/\|/g, '/').slice(0, 330)}${r.others ? ` (and ${r.others} more)` : ''} | ${r.good}${r.good === 'NO' ? `: ${r.goodSaid.slice(0, 200)}` : ''}${r.clean ? '' : ' (NOT CLEAN)'} |`)
if (rows.length !== names.length || rows.some(r => r.caught !== 'yes' || r.good !== 'yes' || !r.clean)) process.exitCode = 1
