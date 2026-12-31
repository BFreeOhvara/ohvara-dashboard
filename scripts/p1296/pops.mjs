// node scripts/p1296/pops.mjs <base> <folder> — every pop-up, menu and empty page of the new look, measured like look.mjs does the pages. WHO, AT, THEME, SHOT, ONLY as there
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { measure } from './look.mjs'
const [, , base, out] = process.argv, env = process.env, list = (v, all) => (v ? v.split(',') : all), C = '/clients/sample-client-7', L = '/leads/sample-lead-1'
const ALL = {
  menu: '/ | button ^Menu$', add: '/ | @add', me: '/ | button ^Your menu', submit: '/clients | button ^Submit a deal$', addlead: '/ | @add | button ^Add a lead', import: '/leads | button ^Add leads$', book: '/calendar | button ^Book a call$', sheet: '/calls | button ^New call sheet$', quick: '/calls | button ^Quick log$', sheets: '/ | @add | button ^Your call sheets',
  athena: '/ | @athena', todos: '/ | @athena | button ^To-dos$', help: '/ | @help', bug: '/ | @me | button ^Report a problem$', bell: '/ | @bell', search: '/ | @search', app: '/ | @menu | button ^Get the app$', news: '/ | button (^Past announcements$|read it)',
  lead: L, 'lead-sheet': `${L} | button ^Call sheet$`, 'lead-call': `${L} | button ^Call$`, 'lead-late': '/ | link ^Open Ellen Park$', 'lead-sold': '/ | link ^Open Ellen Park$ | button ^Sold$', reply: '/leads | button ^Read Ray', live: '/leads | button ^Live transfers', lists: '/leads | button ^See them all', list1: '/leads | button ^Open 2024', merge: '/leads | button ^See them all | button ^Merge campaigns$', spend: '/leads | button ^Change your daily lead spend$', hours: '/leads | button ^Calling hours', cols: '/leads | button Columns',
  change: `${C} | button ^Change`, more: `${C} | button ^More for`, applink: `${C} | button ^More for | button ^Send app link`, old: '/clients/sample-client-4 | button ^More about the old policy$', books: '/clients | button ^Not all$', kept: '/clients | button ^How well', approve: '/clients/sd-1 | button ^It’s approved$',
  cal: '/calendar | button ^Hours and days off$', calhours: '/calendar | button ^Hours and days off$ | button ^Your hours', block: '/calendar | button ^Hours and days off$ | button ^Block a day', month: '/calendar | button ^Month$', training: '/calendar?show=training | button (Price objections|New rates)', how: '/pay | button ^How this works$', seepay: '/team?person=s-ben | button ^See pay',
  gear: '/team | button ^Team settings$', calling: '/team | button ^Team settings$ | button ^Team calling', came: '/team | button ^Team settings$ | button ^Who came to training', off: '/team | button ^Team settings$ | button off.track', somebody: '/team | button ^Add somebody$', hand: '/team | button ^Add somebody$ | button by hand', recruit1: '/team?tab=recruit | button ^Open Maria', card: '/billing | button ^Change$', daily: '/billing | button ^Change daily spend$', pause: '/billing | button ^Pause Fresh leads', receipts: '/billing | button ^Change the email$', invoice: '/billing | button ^Invoice for', states: '/billing | button ^Your states$', pass: '/settings | button ^Change password$', del: '/settings | button ^Delete my account$', where: '/ | button ^What’s where$',
  'no-overview': '/?products=none', 'no-leads': '/leads?products=none', 'no-clients': '/clients?products=none', 'no-calendar': '/calendar?products=none', 'no-calls': '/calls?products=none', 'no-activity': '/activity?products=none', 'no-pay': '/pay?pay=new', 'no-billing': '/billing?products=none', 'none-found': '/clients?show=closed',
}
const AGENT = ['kept'], LEADER = ['seepay', 'gear', 'calling', 'came', 'off', 'somebody', 'hand', 'recruit1'], DESK = ['me', 'cols'], PHONE = ['menu']
mkdirSync(out, { recursive: true }); const src = readFileSync('src/template/shape/seek.js', 'utf8').replace(/^export /gm, '').replace("!e.closest('.sr-only, [inert], [data-strip], .st96')", "!e.closest('.sr-only, [inert]')"), b = await chromium.launch(), t0 = Date.now(); let n = 0, bad = 0
const jobs = list(env.WHO, ['leader']).flatMap(who => list(env.AT, ['desk', 'phone']).flatMap(at => list(env.THEME, ['dark', 'light']).flatMap(theme => list(env.ONLY, Object.keys(ALL)).filter(k => (who === 'leader' ? !AGENT.includes(k) : !LEADER.includes(k)) && !(at === 'phone' ? DESK : PHONE).includes(k)).map(k => ({ who, at, theme, k })))))
await Promise.all(Array.from({ length: Number(env.N || 6) }, async () => {
  const c = {}
  for (let j; (j = jobs.shift());) {
    const { who, at, theme, k } = j, phone = at === 'phone', key = at + theme, way = ALL[k], none = way.includes('products=none')
    if (!c[key]) { const x = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, reducedMotion: 'reduce' }); await x.addInitScript(([t, s]) => { localStorage.setItem('ohvara-theme', t); window.__seek = s }, [theme, src]); c[key] = await x.newPage() }
    const p = c[key], [path, ...rest] = way.split(' | '), [at0, q = ''] = path.split('?'), errs = [], on = e => errs.push(e.message.slice(0, 140)); p.on('pageerror', on); let r = []
    try {
      await p.goto(`${base}/template${at0 === '/' ? '' : at0}?look=new${none ? '' : `&${who === 'leader' ? 'agency' : 'teammember'}=house`}${q ? `&${q}` : ''}`); await p.waitForSelector('.nw-page', { timeout: 15000 }); await p.waitForTimeout(350); await p.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      if (rest.length) { const lost = await p.evaluate(async ([w, ph]) => { const seek = new Function(`${window.__seek}; return seek`)(), r = await seek(w, ph); if (r.el) r.el.click(); return r.lost || null }, [way.replace(/ \| (@\w+)$/, (_, a) => ` | ${a} | any .`).replace(/^(\S+) \| ([^|]+)$/, '$1 | $2'), phone]); if (lost && lost !== 'any .') r.push(`no way: ${lost}`) }
      await p.waitForTimeout(500); r.push(...(await p.evaluate(measure)), ...errs.map(e => `error: ${e}`))
      if (env.SHOT) await p.screenshot({ path: `${out}/${k}-${who}-${at}-${theme}.png` })
    } catch (e) { r.push(`broke: ${e.message.split('\n')[0].slice(0, 120)}`) }
    p.off('pageerror', on); n++; if (r.length) { bad++; console.log(`${k} ${who} ${at} ${theme}\n   ${r.join('\n   ').slice(0, 600)}`) }
  }
}))
await b.close(); console.log(`${n} opened, ${bad} with something, ${Math.round((Date.now() - t0) / 1000)} s`)
