// P1248: the daily walk. Each kind of person opens every page and tab of their menu, and opens and closes the pop-ups on it.
// How it stays light on the live database: one window per person and size, and the pages change inside it (a full load costs the
// database about 30 calls, a page change a few), and never two windows at once.
// The cover: pop-ups are pressed in one theme per size (light on a computer, dark on a phone); the other theme only opens the pages.
// --quick leaves that second theme out. Buttons are pressed only when a rule below names them; what was left alone is written to
// .robot/not-pressed.txt, so a new pop-up nobody listed can be seen.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOME, RUNS, TEAM, TEST_AGENT, calm, make, plain, sleep } from './lib.mjs'

// ── the pages ── [address, what a person calls it, what must be on the screen (when an empty shell could pass for the page)]
const words = (s, at, name) => s.split(' ').map(x => [at + x, `${name}, ${x}`])
const AGENT = who => [
  ['/agent', 'Overview'], ['/agent/leads?tab=all', 'Leads'], ['/agent/leads?tab=outreach&show=all', 'Leads, Outreach'], ['/agent/leads?tab=outreach&show=calls', 'Leads, Outreach, Calls'],
  ['/agent/leads?tab=outreach&show=texts', 'Leads, Outreach, Texts'], ['/agent/leads?tab=hot', 'Leads, Hot leads'], ['/agent/clients', 'Clients'], ['/agent/submit', 'Submit a policy'],
  ['/agent/calendar', 'Calendar'], ['/agent/activity', 'Activity'], ['/agent/billing', 'Billing'], ['/messages', 'Messages'], ['/agent/team?tab=board', 'Team, Leaderboard'],
  ...(who.leads ? [[`/agent/inbounds/${who.leads[2]}`, 'a booked lead', 'text=Robot Cy'], [`/agent/clients/${who.policies[0]}`, 'a client', 'text=Robot Gus']] : []),
]
const DESK = who => [...AGENT(who), ...words('profile setup licence alerts calls email billing look', '/settings?tab=', 'Settings')]
const PHONE = who => [...AGENT(who), ['/agent/more', 'Account'], ...words('search needs today import notif help', '/agent?s=', 'the phone app'), ['/agent/billing?full=1', 'Billing, everything'],
  ...(who.leads ? words('mark booked follow sold', '/agent/leads?lane=', 'Leads') : []), ['/settings', 'Settings'],
  ...words('account notify calendar billing privacy profile zone licence carriers setup calls email receipts appearance password', '/settings?set=', 'Settings')]
const PANEL = '[role="dialog"] h3'   // the person's page is open, with its parts on it
const TEAMS = p => [
  ['/agent/team?tab=agents', 'Team, Agents'], ['/agent/team?tab=board', 'Team, Leaderboard'], ['/agent/team?tab=recruit', 'Team, Recruiting'],
  [`/agent/team?tab=agents&person=${p.sent}`, 'a person who was sent a portal and has not agreed to share', PANEL], [`/agent/team?tab=agents&person=${p.blank}`, 'a person with nothing filled in', PANEL],
  [`/agent/team?tab=agents&person=${p.far}`, 'a person who is far along', PANEL],
  [`/agent/team?tab=agents&person=${p.early}`, 'a person who ticked chapters before saying the course started', PANEL],
  ...['sent', 'far'].flatMap(k => ['today', 'steps', 'info', 'team'].map(t => [`/recruits/${p[k]}/${t}`, `${k === 'far' ? 'the portal of someone far along' : 'the portal of someone who has not agreed'}, ${t}`, `[data-recruit="${t}"]`])),
]
const RECRUIT = [['/recruit/today', 'Today'], ['/recruit/steps', 'My steps'], ...words('start course test license join train calls', '/recruit/steps/', 'My steps'), ['/recruit/info', 'My info'], ...words('name live reach work share files remind', '/recruit/info/', 'My info'), ['/recruit/team', 'My team']]
const VA = [['/fulfillment', 'Overview'], ['/fulfillment/calendar', 'Calendar'], ['/fulfillment/pipeline', 'Clients'], ['/fulfillment/schedule', 'Schedule'], ['/fulfillment/pay', 'Pay'], ['/fulfillment/training', 'Training'], ['/messages', 'Messages']]
const VA_DESK = [...VA, ...words('profile hours pay alerts look', '/settings?tab=', 'Settings')]
const VA_PHONE = [...VA, ['/fulfillment/more', 'Me'], ...words('notif search settings profile pay training help clients', '/fulfillment/more?s=', 'Me')]

// ── which buttons ── a name or a mark on this list, and nothing on the lists after it. The guard refuses any save on top of this.
const RULES = {
  // opens something, whatever it says (still not when the words say it does something)
  marks: '[aria-haspopup],[aria-expanded],[role="tab"],[data-ft-more],a.fx-cover,.ma-lead-open,[data-new-call],[data-sheets-list],[data-import-btn],[data-act="spend"],[data-open],button[data-row],[data-add-password],[data-help],.tp-ev,.fx-wk-ev,.ma-up,a.ma-wk-ev,a.a31-r,.ma-thread,.tp-thread,.fx-kind,.fx-fpill,.pb-pill,.ma-csum-t,button[data-stage],[data-view-tab],[data-person]',
  names: '^(search.*|create|notifications.*|book a call|get the phone app.*|help|help and support|your account.*|month|today|hours|your hours|block (a day|time)|add clients|add a client|add a note.*|import( leads)?|mark|mark result|lapsed|change (your )?daily (lead )?spend|your states|change password|watch the intro.*|report a problem.*|edit profile|how pay works|call brief|request a day off|ask for a day off.*|swap a shift|message an agent.*|new call|call sheets|filters?|sort.*|last month|next month|previous week|next week.*|athena|i need help|all of today|add someone|add a person|invite an agent|taking live transfers.*|(add a lead|call sheet|book a call|import leads|report a bug|feedback on|health conditions|medicines|add clients you already have|add by hand|my sign-up link|invite by email or text|invite an agent|request a day off|how to:|pick their step|log a real blocker|can’t make it|edit name|ask to swap)\\b.*|how to: .*|.*[’\']s record|\\d+:\\d\\d (am|pm)\\b.*)$',
  // these say "send" or "make" but only open the second step; the leader's own test people only
  steps: '[data-send],[data-make],[data-replace]',
  never: '[role="switch"],[role="option"],[role="radio"],input,a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"],a[target="_blank"],a[href^="http"],.is-danger,.tp-danger,.ma-quiet-danger,[data-sign-out],[data-row="signout"],.fx-signout,.ma-signout,.wz-state,.tp-sheet-f .tp-primary,.fx-rec-f .tp-primary,[data-result],[data-say],[data-agree],[data-answer],[data-yes],[data-copy],[data-again],[data-nudge],[data-portal-go],[data-replace-yes],[data-make-yes],[data-unmake],[data-move],[data-confirm-pay],[data-confirm-remove],[data-confirm-lead],[data-confirm-leader],[data-confirm-new],[data-health-yes],[data-help-send],[data-password-save],[data-testid^="call-"],[data-testid="dialer-start"],[data-act="pause"],[data-act="cancel"]',
  words: '\\b(send|resend|text|call|dial|hang up|pay|charge|buy|start|resume|pause|turn (on|off)|go live|launch|publish|post|invite|delete|remove|unlink|archive|cancel|sign out|log out|save|submit|book it|confirm|approve|decline|refund|make .* agent|clock (in|out)|undo|yes|passed|failed|still true|take it|add card|mark all read|(dark|light) mode|switch theme)\\b|^(light|dark|system) *(light|dark|system)?$',
  // long lists of the same thing: the first two are enough
  rows: '.fx-cover,.ma-lead-open,.tp-ev,.fx-wk-ev,.ma-up,.ma-wk-ev,.ma-thread,.tp-thread,.a31-r,[data-person],.ma-note-row,button[data-stage],[role="menuitem"]',
  // the frame around every page: pressed once per window
  frame: '.fx-rail,.fx-top,aside,header.tp-top,.ma-tabbar,.at-fab,.a35-sub,.fx-ib,.fx-ri,.fx-me',
  layers: '[role="dialog"],[role="menu"],[role="listbox"],.tp-layer,.fx-rec-layer,.fx-menu-layer,.fx-pal-layer,.ma-layer,.ma-layer-l,.mx-layer,.ft-layer,.a35-layer,.cs',
}

// Runs inside the page: small helpers the walk calls by name.
const inside = R => {
  if (window.__robot) return
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0' }
  const live = e => !e.closest('[inert],[aria-hidden="true"],.is-leaving') && seen(e)
  // something lies on top of it (a phone screen keeps the one below it): not there for a person
  const covered = e => { const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; const t = document.elementFromPoint(x, y), at = e.closest('.ma-layer,.ma-page,section,main,div[class*="sub"]'); return !!t && !e.contains(t) && !t.contains(e) && !e.parentElement?.contains(t) && !(at && at.contains(t)) && !t.closest(R.frame) }
  const tidy = s => (s || '').replace(/\s+/g, ' ').trim()
  const layers = () => { const all = [...document.querySelectorAll(R.layers)].filter(live); return all.filter(e => !all.some(o => o !== e && o.contains(e))) }
  const nameOf = e => tidy(e.getAttribute('aria-label') || e.innerText || e.title).slice(0, 60)
  const allow = new RegExp(R.names, 'i'), bad = new RegExp(R.words, 'i')
  const find = top => {
    const at = top ? layers().at(-1) : document
    if (!at) return []
    const list = [], count = {}
    for (const e of at.querySelectorAll('button,a[href],[role="tab"],[role="button"],[role="menuitem"]')) {
      if (e.disabled || e.getAttribute('aria-disabled') === 'true' || !live(e) || covered(e)) continue
      const name = nameOf(e), said = tidy(e.innerText), step = e.matches(R.steps)
      if (/^(close|back|go back)/i.test(name) || e.matches('.ma-back,.tp-back,.fx-x,.ma-tab,.fx-tab')) continue
      const ok = !e.matches(R.never) && !e.closest('[role="listbox"]') && (step || allow.test(name) || (e.matches(R.marks) && (e.matches(R.rows) || !bad.test(`${name} ${said}`)))) && !(e.matches('[data-person]') && !/robot/i.test(e.innerText + name))
      const row = e.matches(R.rows) || /^\d+:\d\d (am|pm)\b|[’']s record$|^how to:/i.test(name), kind = [...e.classList].slice(0, 2).join('.') + [...e.attributes].filter(a => /^data-/.test(a.name)).map(a => a.name).join()
      if (ok && row && (count[kind] = (count[kind] || 0) + 1) > 2) continue
      const key = `${row ? `row ${count[kind]} ` : ''}${kind} ${row ? '' : name.replace(/\d+/g, '')}`
      if (!list.some(x => x.key === key)) list.push({ key, name: name || kind, ok, frame: !top && !!e.closest(R.frame), e })
    }
    return list
  }
  window.__robot = {
    layers: () => layers().length,
    menu: () => [...new Set([...document.querySelectorAll('nav a[href^="/"],aside a[href^="/"]')].map(e => e.getAttribute('href')))],
    list: top => find(top).map(({ e, ...x }) => x),
    mark: (key, top) => { document.querySelectorAll('[data-robot]').forEach(e => e.removeAttribute('data-robot')); const x = find(top).find(x => x.key === key); x?.e.setAttribute('data-robot', '1'); return !!x },
    closer: () => { document.querySelectorAll('[data-robot]').forEach(e => e.removeAttribute('data-robot')); const at = layers().at(-1); const all = [...(at || document).querySelectorAll('button')].filter(e => live(e) && !e.matches('[class*="scrim"]') && /^(close|cancel|back|go back|not now|done)\b/i.test(nameOf(e))); const e = all.at(-1) || [...document.querySelectorAll('.ma-back,.tp-back')].filter(live).at(-1); e?.setAttribute('data-robot', '1'); return !!e },
    print: () => `${location.pathname}${location.search}|${layers().length}|${tidy(document.body.innerText)}|${[...document.querySelectorAll('[aria-expanded],[aria-pressed],[aria-selected],[class*="is-on"]')].map(e => `${e.ariaExpanded}${e.ariaPressed}${e.ariaSelected}${e.classList.contains('is-on')}`)}`,
    // everything that is wrong with what is on the screen now
    look: () => {
      const out = [], say = (kind, saw) => out.some(o => o.saw === saw) || out.push({ kind, saw }), body = tidy(document.body.innerText), text = e => tidy(e.innerText).slice(0, 140)
      for (const e of document.querySelectorAll('.ov-crash')) if (seen(e)) say('crash', 'the page crashed: This page ran into a problem')
      for (const e of document.querySelectorAll('[data-part-failed]')) if (seen(e)) say('part', `one part of the page failed (${e.dataset.partFailed}): ${text(e)}`)
      for (const e of document.querySelectorAll('.dz-err,.tp-note-toast.is-bad,[role="alert"]')) {
        if (!live(e) || !text(e) || e.closest('.ov-crash,[data-part-failed]')) continue
        // a form saying what it needs ("Pick the states you're licensed in first") is not an error: noted, not failed
        if (e.matches('.dz-err,.tp-note-toast.is-bad') || /robot tester|couldn[’']t|can[’']t (load|open|reach)|went wrong|broken|failed|error|try again|refused|not allowed/i.test(text(e))) say('error', `an error message: ${text(e)}`); else say('hint', text(e))
      }
      const gate = document.querySelector('[data-gate="err"],[data-gate="out"],[data-gate="old"],[data-gate="bad"],[data-gate="closed"]'); if (gate) say('error', `a closed door: ${text(gate)}`)
      const m = /[^.!?]{0,60}(couldn[’']t (load|open|reach)|something went wrong|something[’']s broken|ran into a problem)[^.!?]{0,40}/i.exec(body); if (m && !out.some(o => o.kind !== 'hint')) say('error', `an error message: ${tidy(m[0])}`)
      const labels = [...document.querySelectorAll('[aria-label],input,textarea')].filter(live).map(e => `${e.getAttribute('aria-label') || ''} ${e.value || ''} ${e.placeholder || ''}`).join(' | ')
const broken = /\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]|\bInvalid Date\b/
      if (broken.test(`${body} | ${labels}`)) {   // the smallest piece that says it, so the failure is called the same every night
        const small = [...document.querySelectorAll('body *')].filter(e => !e.matches('script,style') && seen(e) && broken.test(e.innerText || '')).sort((x, y) => x.innerText.length - y.innerText.length)[0]
        say('words', `broken words on the screen: ${small ? tidy(small.innerText).split(' · ').find(t => broken.test(t)).slice(0, 90) : labels.split(' | ').find(t => broken.test(t))}`)
      }
      const rest = document.body.cloneNode(true); rest.querySelectorAll('nav,aside,script,style,noscript,.lw-sr,[inert]').forEach(e => e.remove()); if (tidy(rest.textContent).length < 25) say('blank', 'a blank page')
      const wide = document.documentElement.scrollWidth - innerWidth; if (wide > 1) say('sideways', `the page scrolls sideways by ${wide} px`)
      for (const e of document.querySelectorAll('main,.tp-main,.fx-main,[data-ma-scroll],.ma-sheet,.mx-sheet,.tp-sheet,.tp-sheet-b,.fx-rec,.fx-menu,.cs')) if (live(e) && e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)) say('sideways', `${e.matches('main,.tp-main,.fx-main,[data-ma-scroll]') ? 'the page' : 'the pop-up'} scrolls sideways by ${e.scrollWidth - e.clientWidth} px`)
      say('theme', document.documentElement.dataset.theme)
      return out
    },
  }
}

// ── one window ──
const SLOW = 'The live database stayed slow, so the walk stopped early and the rest was not checked'
export class Window {
  constructor(ctx, page, notes) { Object.assign(this, { ctx, page, notes, done: new Set(), pages: 0, popups: 0 }) }
  in(fn, ...a) { return this.page.evaluate(([fn, a]) => window.__robot[fn](...a), [fn, a]) }
  async ready() { await this.page.evaluate(inside, RULES) }
  async settle(quiet = 500, ms = 30e3) { await sleep(120); const ok = await this.ctx.settle(this.page, { quiet, ms }); await this.ready(); return ok }
  // go to an address: inside the window like a tap on the menu, or with a full load
  async go(at, full = false) {
    const t = Date.now()
    if (full || !this.page.url().startsWith(HOME)) await this.page.goto(HOME + at, { waitUntil: 'domcontentloaded', timeout: 45e3 })
    else await this.page.evaluate(at => { history.pushState({ idx: (history.state?.idx || 0) + 1, key: Math.random().toString(36).slice(2, 8) }, '', at); dispatchEvent(new PopStateEvent('popstate', { state: history.state })) }, at)
    const ok = await this.settle()
    this.slow = Date.now() - t > 4000   // the live database is slow: visit() lets it breathe before the next page
    return ok
  }
  // what is wrong now. from = where page.blocked stood before the step: a message caused by the guard's own refusal is no failure
  async wrong(from, loaded = true) {
    const p = this.page
    if (p.problems.some(x => x.kind === 'crash')) { await sleep(2200); await this.settle(300) }
    const heard = p.problems.splice(0), seen = await this.in('look'), stopped = p.blocked.slice(from).filter(b => !/fetch-secrets|va_beat/.test(b))
    for (const h of seen.filter(x => x.kind === 'hint')) this.note('a form asked for something', `"${h.saw}" on ${this.name}`)
    const theme = seen.find(x => x.kind === 'theme')?.saw; if (theme !== p.theme) this.note('wrong theme', `${theme}, not ${p.theme}, on ${this.name}${this.last ? ` after "${this.last}"` : ''}`)
    if (!loaded) seen.push({ kind: 'loading', saw: 'it never finished loading' })
    const out = [...seen, ...heard.map(h => h.kind === 'crash' ? { ...h, saw: `an error in the page: ${h.saw}` } : { ...h, saw: `a failed request: ${h.saw}` })]
    return out.filter(x => !['hint', 'theme'].includes(x.kind)).filter(x => { const mine = x.kind === 'error' && (stopped.length || /robot tester never saves/i.test(x.saw)); if (mine) this.note('caused by the guard', `${x.saw} (${[...new Set(stopped)].join(', ')})`); return !mine })
  }
  note(kind, what) { (this.notes[kind] ??= new Set()).add(`${this.page.who}, ${this.page.size}: ${what}`) }
  async fail(x, did, spot) { await this.ctx.fail(this.page, { kind: x.kind, did, saw: x.saw, key: `${x.kind} ${spot} ${plain(x.saw)}` }) }
  // A crash counts at once. Anything else gets one more try after the database has settled: the same again is a failure, and one
  // that went away is kept under "worked the second time", which is a failure of its own at the end.
  async judge(list, did, spot, again) {
    if (!list.length) return
    const now = list.filter(x => ['crash', 'part', 'words', 'sideways', 'blank'].includes(x.kind)), maybe = list.filter(x => !now.includes(x))
    for (const x of now) await this.fail(x, did, spot)
    if (!maybe.length) return
    if (!await calm()) throw new Error(SLOW)
    await sleep(3000)
    const second = await again()
    for (const x of second.filter(x => !now.some(n => n.saw === x.saw))) await this.fail(x, did, spot)
    for (const x of maybe) if (!second.some(s => s.kind === x.kind)) this.notes.slow.push(`${this.page.who}, ${this.page.size}, ${spot}: ${x.saw}`)
  }
  // On Dec 24 even one window pushed the live database so far that background jobs missed their turn. Those start on the minute, so
  // nothing is opened just then, and a database that stays slow ends the walk instead of being pushed further.
  async hush() {
    if (new Date().getSeconds() < 8) await sleep(8000 - new Date().getSeconds() * 1000)
    if (this.slow && !await calm()) throw new Error(SLOW)
    this.slow = false
  }
  async visit([at, name, needs], popups) {
    await this.hush()
    this.at = at; this.name = name; this.last = ''; this.pages++
    const spot = at.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), did = `opened ${name}`, once = async full => { const from = this.page.blocked.length, ok = await this.go(at, full), bad = await this.wrong(from, ok)
      if (needs && !bad.length && !await this.page.locator(needs).filter({ visible: true }).count()) bad.push({ kind: 'missing', saw: 'the page opened without what should be on it' })
      this.standing = bad.map(x => x.saw); return bad }
    await this.judge(await once(false), did, spot, () => once(true))
    if (await this.in('layers').catch(() => 0) === 0 || /person=|[?&]s=|inbounds|clients\/|info\//.test(at)) { if (popups) await this.press(spot) } else this.note('was already open', name)
    if (new URL(this.page.url()).pathname !== at.split('?')[0]) this.note('went elsewhere', `${spot} opened ${new URL(this.page.url()).pathname.replace(/[0-9a-f-]{36}/, ':id')}`)
  }
  // Every allowed button on the page, one after another; the page is put back after each.
  async press(spot) {
    const base = await this.in('layers'), top = base > 0
    const list = await this.in('list', top), screen = this.at.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, ':id').replace(/^(\/recruit\/\w+)\/.*/, '$1')   // the same button on another tab of a page is the same button
    for (const b of list.filter(b => !b.ok)) this.notes.left.add(b.name.replace(/\d+/g, '#'))
    for (const b of list.filter(b => b.ok)) {
      const id = b.frame ? `frame ${b.key}` : `${screen} ${b.key}`
      if (this.done.has(id)) continue
      this.done.add(id)
      await this.one(b, b.frame ? 'every page' : spot, base, top)
    }
  }
  // what a press added to what was already wrong with the page
  async fresh(from) { return (await this.wrong(from, this.loaded)).filter(x => !this.standing.includes(x.saw)) }
  // Presses one button. Returns 'gone' | 'same' | 'changed' | 'layer' | 'page'.
  async tap(b, top) {
    if (!await this.in('mark', b.key, top)) return 'gone'
    const was = await this.in('print'), url = this.page.url(), n = await this.in('layers')
    try { await this.page.click('[data-robot]', { timeout: 4000 }) } catch (e) { this.note('could not press', `"${b.name}" on ${this.name} (${/intercepts/.test(e.message) ? 'something is on top of it' : 'it did not hold still'})`); return 'gone' }
    this.last = b.name; await sleep(150); this.loaded = await this.settle(300, 20e3)
    return await this.in('layers') > n ? 'layer' : this.page.url() !== url ? 'page' : await this.in('print') !== was ? 'changed' : 'same'
  }
  async one(b, spot, base, top) {
    await this.hush()
    const did = `opened ${this.name} and pressed "${b.name}"`, at = `${spot} ${plain(b.name)}`, url = this.page.url()
    const go = async () => { const from = this.page.blocked.length, what = await this.tap(b, top); return [what, what === 'gone' ? [] : await this.fresh(from)] }
    const [what, bad] = await go()
    if (what === 'gone') return
    this.popups++
    await this.judge(bad, did, at, async () => { await this.go(this.at, true); return (await go())[1] })
    if (what === 'same') this.note('did nothing', `"${b.name}" on ${this.name}`)
    if (what === 'layer') {   // one step deeper: the tabs and buttons inside it
      const inner = (await this.in('list', true)), open = await this.in('layers')
      for (const i of inner.filter(i => !i.ok)) this.notes.left.add(i.name.replace(/\d+/g, '#'))
      for (const i of inner.filter(i => i.ok).slice(0, 14)) {
        const id = `${b.key} > ${i.key}`; if (this.done.has(id)) continue; this.done.add(id)
        if (await this.in('layers') < open) { if (await this.tap(b, top) !== 'layer') break }
        const from = this.page.blocked.length, r = await this.tap(i, true)
        if (r === 'gone') continue
        this.popups++
        await this.judge(await this.fresh(from), `${did}, then "${i.name}"`, `${at} ${plain(i.name)}`, async () => { await this.go(this.at, true); await this.tap(b, top); const f = this.page.blocked.length; await this.tap(i, true); return this.fresh(f) })
        if (r === 'layer') await this.close(open, `${did}, then "${i.name}"`, `${at} ${plain(i.name)}`)
        if (r === 'page') { await this.go(this.at); if (base === 0) await this.close(0) }
      }
    }
    if (await this.in('layers') > base) await this.close(base, did, at)
    if (this.page.url() !== url || await this.in('layers') !== base) await this.go(this.at, await this.in('layers') !== base)
  }
  // Closes down to n open pop-ups the way a person would: Escape, then its Close button, then a tap outside.
  async close(n, did, spot) {
    for (const way of ['Escape', 'button', 'button', 'outside']) {
      if (await this.in('layers') <= n) return true
      if (way === 'Escape') await this.page.keyboard.press('Escape')
      else if (way === 'button') { if (await this.in('closer')) await this.page.click('[data-robot]', { timeout: 3000 }).catch(() => {}) }
      else await this.page.mouse.click(4, 4)
      await sleep(320); await this.ready()
    }
    if (await this.in('layers') <= n) return true
    if (did) { const x = { kind: 'stuck', saw: 'a pop-up that would not close' }; await this.fail(x, did, spot) }
    await this.go(this.at, true); return false
  }
}

// The people a Team Leader must be able to open: one sent a portal who hasn't agreed to share (Marcus), one with nothing, one far along,
// and one who ticked chapters with no course start date.
export async function people(ctx) {
  const { run, db } = ctx, ok = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data }
  const sent = (await ctx.person('recruit')).person, bare = as => make(run, 'recruit', { as, account: false })
  const blank = await bare('blank'), far = await bare('far'), early = await bare('early'), ago = n => new Date(Date.now() - n * 864e5).toISOString(), day = n => ago(n).slice(0, 10)
  const token = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join(''), chapters = n => Array.from({ length: n }, (_, i) => ({ n: i + 1, end: day(Math.max(0, 4 - Math.floor(i / 3))) }))
  const page = (who, more) => db.from('team_path').insert({ person_id: who.person, team_id: TEAM, email: who.email, token: token(), made_by: TEST_AGENT, reminders: false, hello_at: ago(20), opened_at: ago(1), ...more })
  const done = Object.fromEntries(['course_start', 'exam_booked', 'fingerprints_booked', 'exam_passed', 'license', 'fingerprints_done', 'npn_issued', 'eterna'].map(k => [k, { at: ago(1), by: 'Robot' }]))
  // no exam result and a fresh start date: either one would ring the test leaders' phones
  ok(await db.from('team_people').update({ done, npn: '20010046', states: ['TX', 'OK'], dates: { course_start: day(4) } }).eq('id', far.person).eq('team_id', TEAM), 'far along')
  ok(await page(far, { info: { first: 'Robot', last: 'Far', street: '1 Test St', city: 'Austin', state: 'TX', zip: '78701', npn: '20010046' }, agreed_at: ago(2), agreed_words: 'Robot test', course: { at: ago(3), final: 'passed', list: chapters(12) } }), 'far along page')
  ok(await page(early, { course: { at: ago(1), list: chapters(3) } }), 'early page')
  return { sent, blank: blank.person, far: far.person, early: early.person }
}

const HEAVY = ['full', 'empty', 'leader'], LIGHT = ['va', 'recruit']
export async function walk(ctx, { kinds = [...HEAVY, ...LIGHT], sizes = ['computer', 'phone'], themes = ['light', 'dark'], pages } = {}) {
  const notes = { left: new Set(), slow: [] }, began = Date.now(); let nPages = 0, nPop = 0, seenAny = false, team
  pages = pages?.map(p => p.replace(/^[A-Z]:\/.*?\/Git(?=\/)/i, ''))   // Git Bash turns "/agent" into a folder on this computer
  const HOMES = ['/agent', '/recruit', '/fulfillment'], wanted = list => !pages ? list : list.filter(([at]) => pages.some(p => p.includes('?') ? at === p : at.split('?')[0] === p || (!HOMES.includes(p) && at.startsWith(`${p}/`))))
  const listFor = async (kind, size, who) => {
    const own = kind === 'recruit' ? RECRUIT : kind === 'va' ? size === 'phone' ? VA_PHONE : VA_DESK : size === 'phone' ? PHONE(who) : DESK(who)
    if (kind !== 'leader') return wanted(own).map(p => [p, true])
    // a leader's own pages are the agent's, already pressed all over by the two agents: here they are only opened
    team ??= people(ctx)
    return [...wanted(TEAMS(await team)).map(p => [p, true]), ...wanted(own.filter(([at]) => !at.startsWith('/agent/team'))).map(p => [p, false])]
  }
  const window_ = async (kind, size) => {
    const t = Date.now(), who = await ctx.person(kind), list = await listFor(kind, size, who), main = size === 'phone' ? 'dark' : 'light'
    if (!list.length) return
    seenAny = true
    const order = themes.includes(main) ? [main, ...themes.filter(x => x !== main && !ctx.quick)] : themes
    const page = await ctx.open(who, { path: null, wide: size === 'phone' ? 390 : 1280, theme: order[0] }), w = new Window(ctx, page, notes), before = ctx.problems.length
    const each = async (x, popups) => { try { await w.visit(x, popups) } catch (e) { if (page.isClosed() || e.message === SLOW) throw e; w.note('the robot tripped', `${x[1]}: ${e.message.split('\n')[0].slice(0, 160)}`); await w.go(x[0], true) } }
    try {
      if (kind === 'recruit' && !pages) {   // the hello they see the first time, then as someone who has tapped "Let's start"
        await each(['/recruit/today', 'their portal for the first time'], false)
        if (!helloed) { helloed = true; const { error } = await ctx.db.from('team_path').update({ hello_at: new Date().toISOString() }).eq('person_id', who.person); if (error) throw new Error(`hello: ${error.message}`) }
        await w.go('/recruit/today', true)
      }
      for (const theme of order) {
        if (theme !== order[0]) { page.theme = theme; await page.evaluate(t => localStorage.setItem('ohvara-theme', t), theme); await w.go(list[0][0][0], true) }
        for (const [x, popups] of list) await each(x, popups && theme === order[0])
        // a page in the menu that isn't on the list above is walked too, so a new one is never missed
        if (theme === order[0] && !pages) for (const at of await w.in('menu')) if (!list.some(([[a]]) => at.split('?')[0] === a.split('?')[0] || (!HOMES.includes(a) && at.startsWith(`${a.split('?')[0]}/`)))) { w.note('new in the menu', at); await each([at, at], true) }
      }
      const n = ctx.problems.length - before
      ctx.log(`${n ? 'BAD ' : 'ok  '} ${kind}, ${size}: ${w.pages} pages (${order.join(' and ')}), ${w.popups} buttons in ${order[0]} (${Math.round((Date.now() - t) / 1000)} s)`)
    } finally { nPages += w.pages; nPop += w.popups; await page.leave() }
  }
  let helloed = false
  const lane = async names => { for (const kind of names.filter(k => kinds.includes(k))) for (const size of sizes) await window_(kind, size) }
  const ends = await Promise.allSettled([lane([...LIGHT, ...HEAVY])]), broke = ends.find(e => e.status === 'rejected')

  if (notes.slow.length) {
    for (const s of new Set(notes.slow)) ctx.log(`  worked the second time: ${s}`)
    ctx.problems.push({ key: 'slow the live database', who: 'robot', size: '', theme: '', page: '', did: 'walked through the portal', saw: `${notes.slow.length} pages or pop-ups that failed once and worked on the second try, the first being ${notes.slow[0]}`, shot: null })
  }
  for (const [k, v] of Object.entries(notes)) if (v instanceof Set && k !== 'left') for (const x of v) ctx.log(`  note, ${k}: ${x}`)
  mkdirSync(RUNS, { recursive: true }); writeFileSync(join(RUNS, 'not-pressed.txt'), [...notes.left].sort().join('\n'))
  ctx.log(`Walk: ${nPages} pages, ${nPop} buttons, ${Math.round((Date.now() - began) / 1000)} s. ${notes.left.size} kinds of button left alone (.robot/not-pressed.txt).${ctx.quick ? ' Quick: the second theme was not opened.' : ' Pop-ups were pressed in one theme per size.'}`)
  if (broke) throw broke.reason
  if (!seenAny) throw new Error(`No page called ${pages?.join(', ')} for ${kinds.join(', ')}`)
  return { pages: nPages, popups: nPop }
}
