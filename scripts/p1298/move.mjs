// P1298 — the moving pages: two pages quickly after each other, back, a slow phone, less motion. When it's quiet again there is one page, all of it there, nothing half faded, nothing still moving.
// node scripts/p1298/move.mjs [base]
import { chromium } from 'playwright'
const B = `${process.argv[2] || 'http://127.0.0.1:5298'}/template`, b = await chromium.launch(); let bad = 0
const quiet = () => { const s = document.querySelector('.nw-scroll'), half = [...s.querySelectorAll('*')].filter(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return r.width > 40 && r.height > 20 && c.visibility === 'visible' && Number(c.opacity) < .35 && !e.closest('svg, :disabled, [aria-disabled=true], .is-out') }).map(e => String(e.className).slice(0, 40)), moved = [...s.querySelectorAll('.nw-page, .nw-card')].filter(e => !['none', 'matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(e).transform)).length
  return { h1: [...document.querySelectorAll('.nw-scroll h1')].map(e => e.innerText.split('\n')[0]), pages: document.querySelectorAll('.nw-page').length, half: half.slice(0, 3), moved, going: document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity && !a.effect?.target?.closest?.('.nw-wave')).length, side: document.documentElement.scrollWidth - innerWidth } }
const run = async (name, { phone, slow = 1, less, who = 'agency=house' }, walk, want) => {
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!phone, hasTouch: !!phone, reducedMotion: less ? 'reduce' : 'no-preference' }), p = await c.newPage(), err = []; p.on('pageerror', e => err.push(e.message.slice(0, 120)))
  await p.goto(`${B}/?look=new&${who}`); await p.waitForSelector('.nw-scroll h1'); await p.waitForTimeout(900)
  if (slow > 1) await (await c.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  const tap = async n => { if (phone && !/^(Overview|Leads|Outreach|Clients)$/.test(n)) { await p.click('.nw-bar >> text=Menu'); await p.waitForTimeout(250); await p.locator('.nw-menu, .fx-menu').getByText(n, { exact: true }).click() } else await p.click(phone ? `.nw-bar >> text="${n}"` : `.nw-lines a:has-text("${n}")`) }
  const extra = await walk(p, tap); await p.waitForTimeout(1300 * Math.min(slow, 3)); const q = await p.evaluate(quiet)
  const ok = q.h1.length === 1 && q.h1[0].startsWith(want) && q.pages === 1 && !q.half.length && !q.moved && !q.going && q.side <= 0 && !err.length && extra !== false; if (!ok) bad++
  console.log(ok ? '✓' : '✗', name, ok ? '' : JSON.stringify({ ...q, err, extra })); await c.close()
}
const fast = list => async (p, tap) => { for (const n of list) { await tap(n); await p.waitForTimeout(50) } }
await Promise.all([
  run('five pages fast', {}, fast(['Leads', 'Clients', 'Pay', 'Team', 'Leads']), 'Leads'),
  run('five pages fast, a slow phone', { phone: true, slow: 5 }, fast(['Leads', 'Clients', 'Overview', 'Outreach', 'Clients']), 'Clients'),
  run('through Menu on a phone', { phone: true }, fast(['Pay', 'Team', 'Calendar']), 'Calendar'),
  run('back twice, right away', {}, async (p, tap) => { await tap('Clients'); await p.waitForTimeout(60); await tap('Pay'); await p.waitForTimeout(60); await p.evaluate(() => history.back()); await p.waitForTimeout(80); await p.evaluate(() => history.back()) }, 'Good'),
  run('less motion: nothing moves', { less: true }, async (p, tap) => { await tap('Leads'); await p.waitForTimeout(60); return (await p.evaluate(() => document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().duration > 20 && a.effect.getKeyframes().some(k => k.transform && k.transform !== 'none')).length)) === 0 }, 'Leads'),
])
await Promise.all([
  run('a new agent, fast', { who: 'teammember=house&products=none' }, fast(['Leads', 'Outreach', 'Clients', 'Overview']), 'Welcome'),
  run('back keeps where you were', {}, async (p, tap) => { await tap('Clients'); await p.waitForTimeout(1100); await p.evaluate(() => { document.querySelector('.nw-scroll').scrollTop = 320 }); await p.waitForTimeout(200); await tap('Pay'); await p.waitForTimeout(1000); await p.goBack(); await p.waitForTimeout(1100); const y = await p.evaluate(() => document.querySelector('.nw-scroll').scrollTop); return Math.abs(y - 320) < 30 || (console.log('  scroll', y), false) }, 'Clients'),
  run('a panel, then away, a slow phone', { phone: true, slow: 4 }, async (p, tap) => { await tap('Leads'); await p.waitForTimeout(900); await p.click('[data-import-btn]'); await p.waitForTimeout(300); await p.keyboard.press('Escape'); await p.waitForTimeout(500); await tap('Clients') }, 'Clients'),
  run('tabs fast', {}, async (p, tap) => { await tap('Team'); await p.waitForTimeout(700); for (const n of ['Recruiting', 'Leaderboard', 'Agents', 'Leaderboard']) { await p.locator('.nw-tabs').first().getByText(n).first().click(); await p.waitForTimeout(40) } }, 'Team'),
])
await b.close(); process.exitCode = bad ? 1 : 0
