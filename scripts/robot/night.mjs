// P1248: the 3 AM run. Windows starts it every night at 3 AM Central (a task called "Ohvara robot tester"), so it needs no AI and no chat open; the
// PC has to be on. It works in a folder of its own, C:/Users/freem/ohvara-robot, and always tests what's live: the newest master, on a copy that
// was made to match live first. What broke goes on the vault's Robot Bugs, and one line about the night with it.
//   node scripts/robot/night.mjs           what Windows starts
//   node scripts/robot/night.mjs --now     the same thing, right now, to see that it works
// To stop it for good (PowerShell):  Unregister-ScheduledTask -TaskName "Ohvara robot tester" -Confirm:$false
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeNight } from './list.mjs'

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), LOGS = join(ROOT, '.robot/nights')
if (basename(ROOT.replace(/[\\/]$/, '')) !== 'ohvara-robot') { console.error('This throws away changes in its folder, so it only runs in ohvara-robot'); process.exit(2) }
mkdirSync(LOGS, { recursive: true })
const LOG = join(LOGS, `${new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}.txt`)
for (const f of readdirSync(LOGS).sort().slice(0, -14)) rmSync(join(LOGS, f))
const write = s => { appendFileSync(LOG, s); process.stdout.write(s) }
// Runs one command, keeps what it says, and never waits longer than it should.
const run = (cmd, args, minutes) => new Promise(ok => {
  write(`\n[${new Date().toLocaleTimeString('en-US', { timeZone: 'America/Chicago' })}] ${cmd} ${args.join(' ')}\n`)
  const p = spawn(cmd, args, { cwd: ROOT, shell: /^np[mx]$/.test(cmd), windowsHide: true }); let out = ''
  const hear = d => { out += d; write(String(d)) }
  p.stdout.on('data', hear); p.stderr.on('data', hear); p.on('error', e => { hear(e.message); ok({ code: 1, out }) })
  const late = setTimeout(() => { hear(`\nstopped after ${minutes} minutes`); spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }) }, minutes * 60e3)
  p.on('close', code => { clearTimeout(late); ok({ code: code ?? 1, out }) })
})
const last = s => s.trim().split('\n').filter(l => l.trim() && !/^\s*(at |>|npm )/.test(l)).slice(-1)[0]?.trim().slice(0, 200) || 'no reason given'
const need = async (what, r) => { const x = await r; if (x.code) throw new Error(`${what}: ${last(x.out)}`); return x }

try {
  // the newest code; this file itself is read already, everything after it comes from the new one
  await need('The newest code could not be fetched', run('git', ['fetch', '--quiet', 'origin', 'master'], 5))
  await need('The newest code could not be put in place', run('git', ['checkout', '--quiet', '--detach', '--force', 'origin/master'], 3))
  // its own packages and browser, put in again only when the list of them changed
  const lock = readFileSync(join(ROOT, 'package-lock.json'), 'utf8'), have = join(ROOT, '.robot/packages')
  if (!existsSync(have) || readFileSync(have, 'utf8') !== lock) {
    await need('The packages could not be put in', run('npm', ['ci', '--no-audit', '--no-fund', '--loglevel', 'error'], 20))
    await need('The browser could not be put in', run('npx', ['playwright', 'install', 'chromium'], 10))
    writeFileSync(have, lock)
  }
  // a copy that crawls is left alone. Comparing it would slow it down more, and a fresh start that's cut off halfway leaves it empty for everybody.
  const { calm, patient, tired } = await import('./lib.mjs'); patient(45 * 60e3)
  if (!await calm()) throw new Error('The test copy did not answer for 45 minutes. If nobody is testing there and it still doesn\'t, it needs to sleep and wake (Test Copy P1259, "It can get stuck").')
  // the copy: matching live, with fresh made-up people. Left as it is while a builder has work on it.
  let note = ''
  const same = await run('npm', ['run', 'copy', '--silent', '--', 'same'], 5)
  if (same.code) {
    if (!/live differ in/.test(same.out) && tired(same.out)) throw new Error(`The copy could not be compared with live: ${last(same.out)}`)
    const r = await run('npm', ['run', 'copy', '--silent', '--', 'reset'], 15)
    if (r.code && /Someone may be testing|has had the copy since/.test(r.out)) note = 'A builder was using the copy, so it did not match live exactly. '
    else if (r.code) throw new Error(`The copy could not be made fresh: ${last(r.out)}`)
  }
  await need('The portal could not be built', run('npm', ['run', 'copy', '--silent', '--', 'portal'], 10))
  const r = await run(process.execPath, ['--no-deprecation', 'scripts/robot/index.mjs', '--night', ...(note ? ['--mixed'] : [])], 120)
  if (!/^\d+ (pages|jobs)/m.test(r.out)) throw new Error(`The robot did not finish: ${last(r.out)}`)
  if (note) closeNight(`${note}See the line under this one.`)
} catch (e) { write(`\n${e.stack || e.message}\n`); closeNight(`NOT TESTED. ${e.message}`); process.exitCode = 1 }
