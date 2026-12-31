// P1248: the walk. Each kind of person opens every page and tab of their menu, and opens and closes the pop-ups on it.
// One window per person and size: the pages change inside it, like a tap on the menu. Each page and pop-up is looked at in light and in dark
// without loading it again (the portal follows the computer's own setting). A page is ready when nothing is loading any more, not after a wait.
// --quick leaves the second theme out. Buttons are pressed only when a rule below names them; what was left alone is written to
// .robot/not-pressed.txt, so a new pop-up nobody listed can be seen, and small things to know to .robot/notes.txt.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { FROZE, HOME, RUNS, SLOW, TEAM, TEST_AGENT, addClient, calm, copyWas, crashKey, crashWords, forget, loaded, make, plain, scrub, sleep, steady, tired, within } from './lib.mjs'

// ── the pages ── [address, what a person calls it, what must be on the screen (when an empty shell, or another page, could pass for it)]
const words = (s, at, name) => s.split(' ').map(x => [at + x, `${name}, ${x}`])
const named = (at, css, set) => Object.entries(set).map(([k, name]) => [at + k, `Settings, ${name}`, css(name)])   // a wrong address opens the first one, so it must say which one it is
const TAB = name => `[role="tabpanel"][aria-label="${name}"]`, TITLE = name => `h1:text-is("${name}")`
// Someone who isn't signed in. The links are made up, so those pages must say so.
const OUT = [['/login', 'the sign-in page', 'input[type="password"]'], ['/signup', 'the sign-up page', 'h2'], ['/join', 'the page to join a team', 'h2'], ['/reset-password', 'the page for a new password', 'h2'], ['/confirm-email?token=robot', 'the page that confirms an email', 'h2'],
  ['/r/robot', 'a link to move a call', 'h1'], ['/b/robot', 'a link to book a call', 'h1'], ['/sign/robot', 'a link to sign a form', 'h1'], ['/j/robot', 'a link to join a team', 'h2'], ['/protect', 'the mortgage protection page', 'h1']]
const OUT_ASKS = { fn: ['self-signup:status', 'recovery-reschedule:info', 'claim-invite:check', 'account-email:confirm'], rpc: ['book_link_view', 'team_link_join'] }
const AGENT = who => [
  ['/agent', 'Overview'], ['/agent/leads?tab=all', 'Leads', who.leads && 'text=Robot Di'], ['/agent/leads?tab=outreach&show=all', 'Leads, Outreach'], ['/agent/leads?tab=outreach&show=calls', 'Leads, Outreach, Calls'],
  ['/agent/leads?tab=outreach&show=texts', 'Leads, Outreach, Texts'], ['/agent/leads?tab=hot', 'Leads, Hot leads'], ['/agent/clients', 'Clients', who.leads && 'text=Robot Gus'],
  ['/agent/clients?saving=1', 'Clients, Needs saving', who.leads && '[data-saving="mine"]'], ['/agent/submit', 'Submit a policy'],
  ['/agent/calendar', 'Calendar'], ['/agent/activity', 'Activity', who.leads && ['text=Robot Cy', 'text=Robot Di']], ['/agent/billing', 'Billing'], ['/agent/pay', 'Pay'], ['/messages', 'Messages'], ['/agent/team?tab=agents', 'Team, Agents'], ['/agent/team?tab=board', 'Team, Leaderboard', 'h2:text-is("Leaderboard")'],
  ...(who.leads ? [[`/agent/inbounds/${who.leads[2]}`, 'a booked lead', 'text=Robot Cy'], [`/agent/clients/${who.policies[0]}`, 'a client', 'text=$75']] : []),
]
const DESK = who => [...AGENT(who), ...named('/settings?tab=', TAB, { profile: 'Profile', licence: 'Licence', alerts: 'Notifications', calls: 'Booking hours', billing: 'Billing', look: 'Appearance' }), ['/settings?tab=setup', 'Settings, Your setup', 'h2:text-is("Your setup")'],
  ...(who.kind === 'empty' ? [] : [['/settings?tab=email', 'Settings, Carrier emails', 'h2:text-is("Connect carrier emails")']])]   // only with Servicing
const PHONE = who => [...AGENT(who), ['/agent/more', 'Account'], ...words('search needs today import notif help', '/agent?s=', 'the phone app'), ['/agent/billing?full=1', 'Billing, everything'],
  ...(who.leads ? words('mark booked follow sold', '/agent/leads?lane=', 'Leads') : []), ['/settings', 'Settings'],
  ...named('/settings?set=', TITLE, { account: 'Account', notify: 'Notifications', calendar: 'Calls and calendar', billing: 'Billing', privacy: 'Privacy and security', profile: 'Edit profile', zone: 'Time zone', licence: 'Licensed states', carriers: 'Carriers you write with',
    setup: 'Your setup', calls: 'Booking hours', email: 'Carrier emails', receipts: 'Receipts', appearance: 'Theme', password: 'Password' })]
const PANEL = '[role="dialog"] h3'   // the person's page is open, with its parts on it
const TEAMS = p => [
  ['/agent/team?tab=agents', 'Team, Agents'], ['/agent/team?tab=agents&saving=1', 'Team, Agents, Policies that need saving', '[data-saving-team]'], ...[['board', 'Leaderboard'], ['retention', 'Retention'], ['recruit', 'Recruiting']].map(([k, name]) => [`/agent/team?tab=${k}`, `Team, ${name}`, `[data-tab="${k}"]`]),
  ['/agent/team?tab=settings', 'Team, Team settings'], ['/agent/team?tab=invite', 'Team, Invite'], ['/agent/pay?who=team', 'Pay, Team', '[data-pay-team]'], [`/agent/pay?who=${p.eterna}`, 'the pay of one person from Eterna', '[data-pay-lead]'],
  [`/agent/team?tab=agents&person=${p.sent}`, 'a person who was sent a portal and has not agreed to share', PANEL], [`/agent/team?tab=agents&person=${p.blank}`, 'a person with nothing filled in', PANEL],
  [`/agent/team?tab=agents&person=${p.far}`, 'a person who is far along', PANEL],
  [`/agent/team?tab=agents&person=${p.early}`, 'a person who ticked chapters before saying the course started', PANEL],
  [`/agent/team?tab=agents&person=${p.eterna}`, 'somebody who came in from Eterna', '[data-quiet-person] [data-policy]'],
  ...['sent', 'far'].flatMap(k => ['today', 'steps', 'info', 'team'].map(t => [`/recruits/${p[k]}/${t}`, `${k === 'far' ? 'the portal of someone far along' : 'the portal of someone who has not agreed'}, ${t}`, `[data-recruit="${t}"]`])),
]
const RECRUIT = [['/recruit/today', 'Today'], ['/recruit/steps', 'My steps'], ...words('start course test license join train calls', '/recruit/steps/', 'My steps'), ['/recruit/info', 'My info'], ...words('name live reach work share files remind', '/recruit/info/', 'My info'), ['/recruit/team', 'My team']]
const VA = v => [['/fulfillment', 'Overview'], ['/fulfillment/calendar', 'Calendar'], ['/fulfillment/pipeline', 'Clients', 'text=Robot Kit'], ['/fulfillment/schedule', 'Schedule'], ['/fulfillment/pay', 'Pay', 'text=$240'], ['/fulfillment/training', 'Training'], ['/messages', 'Messages'],
  [`/fulfillment/pipeline/${v.client}`, 'a client', 'text=Robot Kit']]
const VA_DESK = v => [...VA(v), [`/fulfillment/calendar/${v.client}`, 'a booked call', 'text=Robot Kit'], ...named('/settings?tab=', TAB, { profile: 'Profile', hours: 'Shift', pay: 'Pay details', alerts: 'Notifications', look: 'Appearance' })]
const VA_PHONE = v => [...VA(v), ['/fulfillment/more', 'Me'], ...words('notif search settings profile pay training help clients', '/fulfillment/more?s=', 'Me'), [`/fulfillment/more?s=client&c=${v.client}`, 'a client', 'text=Robot Kit'],
  ...named('/fulfillment/more?s=settings&t=', TITLE, { account: 'Account', alerts: 'Notifications', shifts: 'Shifts', pay: 'Pay details', privacy: 'Privacy and security', zone: 'Time zone' })]
// The admin sees everyone on the copy, so the pages of one person, lead and client are those of the copy's own made-up people.
const BOSS = a => [['/admin', 'Overview'], ['/admin?alone=1', 'Clients who need an agent'], ['/admin/agents', 'Agents'], ['/admin/fulfillment', 'Fulfillment'], [`/admin/fulfillment/${a.va}`, 'a VA', 'text=Val'], ['/admin/inbounds', 'Leads'], [`/admin/inbounds/${a.lead}`, 'a lead'],
  ['/admin/pay', 'Pay, which only the owner has', 'text=isn’t on for you yet'], ['/admin/pipeline', 'Clients'], [`/admin/pipeline/${a.client}`, 'a client'], ['/admin/setup', 'Setup'], ['/admin/billing', 'Revenue'], ['/admin/messages', 'Messages'], ['/admin/settings', 'Settings'], ['/admin/bugs', 'Bug reports'], ['/admin/compliance', 'Compliance'], ['/admin/activity', 'Activity'], ['/admin/tests', 'Tests that need you', 'text=Tap I’m ready. Ohvara does the rest']]
// P1285: Our team on Agents is the Team Leaders' own page, so its tabs are looked at here too, and one person's page with what only the admin has on it.
const OURS = a => [...[['board', 'Leaderboard'], ['retention', 'Retention'], ['recruit', 'Recruiting']].map(([k, name]) => [`/admin/agents?tab=${k}`, `Agents, Our team, ${name}`, `[data-tab="${k}"]`]),
  [`/admin/agents?person=${a.agent}`, 'someone on Our team', ['text=Felix', '[role="dialog"] h3:text-is("Ohvara account")']], ...words('agencies solo', '/admin/agents?tab=', 'Agents')]
const BOSS_DESK = a => [...BOSS(a), ...OURS(a), ...words('calendar rota requests pay lines bank', '/admin/fulfillment?tab=', 'Fulfillment'), ...words('ai reactivation', '/admin/inbounds?view=', 'Leads'),
  ...words('results agents va charges payouts stripe', '/admin/billing?tab=', 'Revenue'), ['/admin/ads', 'Ads'], ['/admin/ads?tab=creatives', 'Ads, Creatives'], ...named('/admin/settings?tab=', TAB, { people: 'People', audit: 'Audit log', prefs: 'Preferences', test: 'Test team' })]
const BOSS_PHONE = a => [...BOSS(a), ...OURS(a), ...words('money', '/admin?s=', 'Home'), ...words('notif search unassigned ai payouts plans settings profile deedstone help audit', '/admin/settings?s=', 'You'), ...named('/admin/settings?s=settings&t=', TITLE, { account: 'Account', alerts: 'Notifications', privacy: 'Privacy and security', test: 'Test team', zone: 'Time zone' }),
  [`/admin/settings?s=bug&t=${a.bug}`, 'a bug report', 'text=Robot']]

// ── the menu ── what must be in it: on a computer the addresses it goes to, on a phone the words on the bottom bar. A page that's in the menu and not on
// the lists above is walked too.
const MINE = ['/agent /agent/leads /agent/clients /agent/calendar /agent/activity /agent/billing /messages /settings', 'Home, Leads, Calendar, Messages, Account']
const MENU = {
  empty: MINE, full: MINE, leader: [`${MINE[0]} /agent/team`, MINE[1]], recruit: ['/recruit/today /recruit/steps /recruit/info /recruit/team', 'Today, My steps, My info, My team'],
  va: ['/fulfillment /fulfillment/calendar /fulfillment/pipeline /fulfillment/schedule /fulfillment/pay /fulfillment/training /messages /settings', 'Today, Calendar, Schedule, Messages, Me'],
  admin: ['/admin /admin/agents /admin/fulfillment /admin/inbounds /admin/pipeline /admin/setup /admin/billing /admin/messages /admin/ads /admin/activity /admin/compliance /admin/settings', 'Home, Agents, Team, Messages, You'],
}

// ── which buttons ── a name or a mark on this list, and nothing on the lists after it. The guard refuses any save on top of this.
const RULES = {
  // opens something, whatever it says (still not when the words say it does something)
  marks: '.ma-tab,summary,[aria-haspopup],[aria-expanded],[role="tab"],[data-ft-more],a.fx-cover,.ma-lead-open,[data-new-call],[data-sheets-list],[data-import-btn],[data-act="spend"],[data-open],button[data-row],[data-add-password],[data-help],.tp-ev,.fx-wk-ev,.ma-up,a.ma-wk-ev,a.a31-r,.ma-thread,.tp-thread,.fx-kind,.fx-fpill,.pb-pill,.ma-csum-t,button[data-stage],[data-view-tab],[data-person]',
  names: '^(search.*|create|notifications.*|book a call|get the phone app.*|help|help and support|your account.*|month|today|hours|your hours|block (a day|time)|add clients|add a client|add a note.*|import( leads)?|mark|mark result|lapsed|change (your )?daily (lead )?spend|your states|change password|watch the intro.*|report a problem.*|edit profile|how pay works|call brief|request a day off|ask for a day off.*|swap a shift|message an agent.*|new call|call sheets|filters?|sort.*|last month|next month|previous week|next week.*|athena|i need help|all of today|add someone|add a person|invite an agent|taking live transfers.*|(add a lead|call sheet|book a call|import leads|report a bug|feedback on|health conditions|medicines|add clients you already have|add by hand|my sign-up link|invite by email or text|invite an agent|request a day off|how to:|pick their step|log a real blocker|can’t make it|edit name|ask to swap|ask for a file|log a call|send a form to sign|start lesson|send to agent|pass on)\\b.*|move|open client|open the call|open calendar|show closed clients|start training|how to: .*|.*[’\']s record|\\d+:\\d\\d (am|pm)\\b.*)$',
  // a tab or a fold: what it shows is pressed too, while it's open
  opens: 'summary,[role="tab"],[data-view-tab]',
  // these say "send" or "make" but only open the second step; the leader's own test people only
  steps: '[data-send],[data-make],[data-replace]',
  never: '[role="switch"],[role="option"],[role="radio"],input,a[href^="tel:"],a[href^="sms:"],a[href^="mailto:"],a[target="_blank"],a[href^="http"],.is-danger,.tp-danger,.ma-quiet-danger,[data-sign-out],[data-row="signout"],.fx-signout,.ma-signout,.wz-state,.tp-sheet-f .tp-primary,.fx-rec-f .tp-primary,[data-result],[data-say],[data-agree],[data-answer],[data-yes],[data-copy],[data-again],[data-nudge],[data-portal-go],[data-replace-yes],[data-make-yes],[data-unmake],[data-move],[data-confirm-pay],[data-confirm-remove],[data-confirm-lead],[data-confirm-leader],[data-confirm-new],[data-health-yes],[data-help-send],[data-password-save],[data-testid^="call-"],[data-testid="dialer-start"],[data-act="pause"],[data-act="cancel"]',
  words: '\\b(send|resend|text|call|dial|hang up|pay|charge|buy|start|resume|pause|turn (on|off)|go live|launch|publish|post|invite|delete|remove|unlink|archive|cancel|sign out|log out|save|submit|book it|confirm|approve|decline|refund|make .* agent|clock (in|out)|undo|yes|passed|failed|still true|take it|add card|mark all read|(dark|light) mode|switch theme)\\b|^(light|dark|system) *(light|dark|system)?$',
  // long lists of the same thing: the first two are enough
  rows: '.fx-cover,.ma-lead-open,.tp-ev,.fx-wk-ev,.ma-up,.ma-wk-ev,.ma-thread,.tp-thread,.a31-r,[data-person],.ma-note-row,button[data-stage],[role="menuitem"]',
  // the frame around every page: pressed once per window
  frame: '.fx-rail,.fx-top,aside,header.tp-top,.ma-tabbar,.at-fab,.a35-sub,.fx-ib,.fx-ri,.fx-me',
  // stays until a result is picked, on purpose, and the browser remembers it
  picks: '.va-result', kept: 'ohvara-va-pending-result',
  layers: '[role="dialog"],[role="menu"],[role="listbox"],.tp-layer,.fx-rec-layer,.fx-menu-layer,.fx-pal-layer,.ma-layer,.ma-layer-l,.mx-layer,.ft-layer,.a35-layer,.cs',
}

// Runs inside the page: small helpers the walk calls by name.
const inside = R => {
  if (window.__robot || top !== window) return
  const seen = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) }   // also no for what's inside a closed fold
  const live = e => !e.closest('[inert],[aria-hidden="true"],.is-leaving') && seen(e)
  // something lies on top of it (a phone screen keeps the one below it): not there for a person
  const screen = () => [...document.querySelectorAll('.ma-layer-r:not(.is-under)')].filter(live).at(-1)   // a phone's open screen; the ones below it stay in the page
  const covered = e => { const sub = screen(); if (sub && !sub.contains(e) && !e.closest(`${R.layers},.ma-tabbar`)) return true
    const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false; const t = document.elementFromPoint(x, y), at = e.closest('.ma-layer,.ma-page,section,main,div[class*="sub"]'); return !!t && !e.contains(t) && !t.contains(e) && !e.parentElement?.contains(t) && !(at && at.contains(t)) && !t.closest(R.frame) }
  const tidy = s => (s || '').replace(/\s+/g, ' ').trim()
  const layers = () => { const all = [...document.querySelectorAll(R.layers)].filter(live); return all.filter(e => !all.some(o => o !== e && o.contains(e))) }
  const spotOf = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }
  const mark = e => { document.querySelectorAll('[data-robot]').forEach(x => x.removeAttribute('data-robot')); e?.setAttribute('data-robot', '1'); return !!e }
  const off = () => { const all = [...document.querySelectorAll('button,a[href]')].filter(seen); return !layers().length && all.length > 3 && !all.some(live) }
  const nameOf = e => tidy(e.getAttribute('aria-label') || e.innerText || e.title).slice(0, 60)
  const allow = new RegExp(R.names, 'i'), bad = new RegExp(R.words, 'i')
  const find = top => {
    const at = top ? layers().at(-1) : document
    if (!at) return []
    const list = [], count = {}
    for (const e of at.querySelectorAll('button,a[href],summary,[role="tab"],[role="button"],[role="menuitem"]')) {
      if (e.disabled || e.getAttribute('aria-disabled') === 'true' || !live(e) || covered(e)) continue
      const name = nameOf(e), said = tidy(e.innerText), step = e.matches(R.steps), arrow = !top && e.matches('.ma-back,.tp-back')
      if (!arrow && (/^(close|back|go back)/i.test(name) || e.matches('.ma-back,.tp-back,.fx-x'))) continue
      const ok = arrow || !e.matches(R.never) && !e.closest('[role="listbox"]') && (step || allow.test(name) || (e.matches(R.marks) && (e.matches(R.rows) || !bad.test(`${name} ${said}`)))) && !(e.matches('[data-person]') && !/robot/i.test(e.innerText + name))
      const row = e.matches(R.rows) || /^\d+:\d\d (am|pm)\b|[’']s record$|^how to:/i.test(name), kind = [...e.classList].filter(c => c !== 'is-on').slice(0, 2).join('.') + [...e.attributes].filter(a => /^data-/.test(a.name) && a.name !== 'data-robot').map(a => a.name).join()
      if (ok && row && (count[kind] = (count[kind] || 0) + 1) > 2) continue
      const key = `${row ? `row ${count[kind]} ` : ''}${kind} ${row ? '' : name.replace(/\d+/g, '')}`
      if (!list.some(x => x.key === key)) list.push({ key, name: name || kind, spot: row ? `a row ${kind}` : name || kind, ok, opens: e.matches(R.opens), frame: !top && !!e.closest(R.frame), e })
    }
    return list
  }
  window.__robot = {
    layers: () => layers().length,
    picks: () => { const e = [...document.querySelectorAll(R.picks)].some(live); if (e) localStorage.removeItem(R.kept); return e },
    off,
    menu: () => [...new Set([...document.querySelectorAll('nav a[href^="/"],aside a[href^="/"]')].map(e => e.getAttribute('href')))],
    bar: () => [...document.querySelectorAll('.ma-tabbar .ma-tab')].map(nameOf),
    list: top => find(top).map(({ e, ...x }) => x),
    mark: (key, top) => { const e = find(top).find(x => x.key === key)?.e; e?.scrollIntoViewIfNeeded?.(); return mark(e) },
    // is the button about to be pressed already on, like the tab that's open?
    on: () => { const e = document.querySelector('[data-robot]'), on = '[aria-selected="true"],[aria-pressed="true"],[aria-checked="true"],[aria-current]:not([aria-current="false"]),.is-on,.on'; return !!e && (e.matches(on) || !!e.querySelector(on)) },
    // the X of what's open, when a person can reach it
    x: () => mark(layers().flatMap(l => [...l.querySelectorAll('button')]).filter(e => live(e) && !e.matches('[class*="scrim"]') && /^close\b/i.test(nameOf(e)) && e.contains(document.elementFromPoint(...spotOf(e)))).at(-1)),
    closer: () => { const all = [...(layers().at(-1) || document).querySelectorAll('button')].filter(e => live(e) && !e.matches('[class*="scrim"]') && /^(close|cancel|back|go back|not now|done)\b/i.test(nameOf(e))); return mark(all.at(-1) || [...document.querySelectorAll('.ma-back,.tp-back')].filter(live).at(-1)) },
    print: () => `${location.pathname}${location.search}|${layers().length}|${tidy(document.body.innerText)}|${[...document.querySelectorAll('[aria-expanded],[aria-pressed],[aria-selected],[class*="is-on"]')].map(e => `${e.ariaExpanded}${e.ariaPressed}${e.ariaSelected}${e.classList.contains('is-on')}`)}|${[...document.querySelectorAll('*')].map(e => e.scrollTop || e.scrollLeft ? `${Math.round(e.scrollTop)},${Math.round(e.scrollLeft)}` : '').join('')}|${document.activeElement?.matches('input,textarea,select,[contenteditable]') ? [...document.querySelectorAll('input,textarea,select,[contenteditable]')].indexOf(document.activeElement) : ''}`,
    // everything that is wrong with what is on the screen now. why: what a failure is known by, when its words can change from night to night
    look: () => {
      const out = [], say = (kind, saw, why, toast) => out.some(o => o.saw === saw) || out.push({ kind, saw, why, toast }), text = e => tidy(e.innerText).slice(0, 140)
      // the portal's own crash lines, read out on the admin's Bug reports page, say nothing about the page they're on
      const auto = e => (e.innerText || '').includes('[Automatic]'), quoted = auto(document.body) ? [...document.querySelectorAll('body *')].filter(e => auto(e) && ![...e.children].some(auto)) : []
      const own = e => quoted.reduce((s, q) => e.contains(q) || q.contains(e) ? s.replace(tidy(q.innerText), ' ') : s, tidy(e.innerText))
      // what a person has in front of them. The phone's other tabs stay in the page, switched off, and so do the screens below the open one
      const sub = screen(), front = sub ? [sub, ...layers().filter(l => !sub.contains(l))] : [document.body], rest = [...document.querySelectorAll('.ma-page[inert]')]
      const body = front.map(o => rest.reduce((s, h) => o.contains(h) && tidy(h.innerText) ? s.replace(tidy(h.innerText), ' ') : s, own(o))).join(' ')
      for (const e of document.querySelectorAll('.ov-crash')) if (seen(e)) say('crash', 'This page ran into a problem')
      for (const e of document.querySelectorAll('[data-part-failed]')) if (seen(e)) say('part', `one part of the page failed (${e.dataset.partFailed}): ${text(e)}`, e.dataset.partFailed)
      for (const e of document.querySelectorAll('.dz-err,.tp-note-toast.is-bad,[role="alert"]')) {
        if (!live(e) || !text(e) || e.closest('.ov-crash,[data-part-failed]')) continue
        // a form saying what it needs ("Pick the states you're licensed in first") is not an error: noted, not failed
        if (e.matches('.dz-err,.tp-note-toast.is-bad') || /robot tester|couldn[’']t|can[’']t (load|open|reach)|didn[’']t (load|save|work)|went wrong|broken|(?<!\b(draft|payment|card) )failed|error|try again|refused|not allowed/i.test(text(e))) say('error', `an error message: ${text(e)}`, undefined, e.matches('.tp-note-toast') ? text(e) : undefined); else say('hint', text(e))
      }
      const gate = document.querySelector('[data-gate="err"],[data-gate="out"],[data-gate="old"],[data-gate="bad"],[data-gate="closed"]'); if (gate) say('error', `a closed door: ${text(gate)}`)
      const m = /[^.!?]{0,60}(couldn[’']t (load|open|reach (us|ohvara|the))|didn[’']t load|something went wrong|something[’']s broken|ran into a problem)[^.!?]{0,40}/i.exec(body); if (m && !out.some(o => o.kind !== 'hint')) say('error', `an error message: ${tidy(m[0])}`)
      const labels = [...document.querySelectorAll('[aria-label],input,textarea')].filter(live).map(e => `${e.getAttribute('aria-label') || ''} ${e.value || ''} ${e.placeholder || ''}`)
      const broken = /\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]|\bInvalid Date\b/
      if (broken.test(body) || labels.some(t => broken.test(t))) {   // the smallest piece that says it, with a few words around it
        const small = front.flatMap(o => [...o.querySelectorAll('*')]).filter(e => !rest.some(h => h.contains(e) || e.contains(h)) && !e.matches('script,style') && e.getClientRects().length && broken.test(own(e))).sort((x, y) => x.innerText.length - y.innerText.length)[0], says = small ? own(small).split(' · ').find(t => broken.test(t)) : tidy(labels.find(t => broken.test(t)))
        const near = n => { const m = broken.exec(says); return new RegExp(`(\\S+\\s+){0,${n}}\\S*$`).exec(says.slice(0, m.index))[0] + m[0] + new RegExp(`^\\S*(\\s+\\S+){0,${n}}`).exec(says.slice(m.index + m[0].length))[0] }
        say('words', `broken words on the screen: ${near(4)}`, near(1))
      }
      // a title and a row of tabs with nothing under it is blank too. The emptiest real page has 39 letters there
      const left = (e, frame) => { const c = e.cloneNode(true); c.querySelectorAll(`nav,aside,script,style,noscript,.lw-sr,[inert]${frame}`).forEach(x => x.remove()); return tidy(c.textContent).length }
      const part = sub || document.querySelector('.ma-page.is-on') || document.querySelector('main,.tp-main')
      const here = `${location.pathname}${location.search}`
      if ((part && left(part, ',h1,[role="tablist"],.ma-back') < 25) || (body.length < 400 && left(document.body, '') < 25)) say('blank', 'a blank page', here)
      // clientWidth, not innerWidth: a phone zooms out to fit what sticks out, and then innerWidth says nothing is wrong
      const page = document.documentElement, slides = e => e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(e).overflowX)
      // said with the smallest piece that ends where the sliding ends: that's what sticks out, and what the trouble is known by
      const aside = (e, what) => { const by = e.scrollWidth - e.clientWidth, end = e === page ? e.clientWidth - scrollX : e.getBoundingClientRect().x + e.clientLeft + e.clientWidth - e.scrollLeft
        const t = tidy([...e.querySelectorAll('*')].filter(x => live(x) && Math.abs(x.getBoundingClientRect().right - end - by) < 2).at(-1)?.innerText).slice(0, 40); say('sideways', `the ${what} scrolls sideways by ${by} px${t ? `, "${t}" sticks out` : ''}`, `sideways ${what} ${t}`) }
      if (page.scrollWidth > page.clientWidth + 1) aside(page, 'page')
      for (const e of document.querySelectorAll('main,.tp-main,.fx-main,[data-ma-scroll]')) if (live(e) && slides(e)) aside(e, 'page')
      // a pop-up, or the tall part of it that scrolls; a low strip that slides is meant to
      for (const l of layers()) for (const e of [l, ...l.querySelectorAll('*')]) if (slides(e) && live(e) && e.clientHeight > 200 && e.clientHeight > l.clientHeight * .4) { aside(e, 'pop-up'); break }
      // what nobody can reach: cut off at the right edge, below the screen with nothing that scrolls to it, or under something invisible
      for (const e of document.querySelectorAll('main,.tp-main,.fx-main,[data-ma-scroll]')) if (live(e) && !slides(e) && e.clientWidth > 200 && e.scrollWidth > e.clientWidth + 1) say('cut', `part of the page is cut off at the right edge (${e.scrollWidth - e.clientWidth} px)`, here)
      const rolls = e => { for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return true; return !/hidden|clip/.test(getComputedStyle(page).overflowY) && page.scrollHeight > page.clientHeight + 1 }
      const lost = [...(layers().at(-1) || sub || document).querySelectorAll('button,a[href]')].filter(e => { const y = spotOf(e)[1]; return (y >= innerHeight || y <= 0) && live(e) && !rolls(e) })
      if (lost.length) { const n = lost.length - 1, first = nameOf(lost[0]); say('cut', `"${first}"${n ? ` and ${n} more button${n > 1 ? 's' : ''} are` : ' is'} off the screen, and nothing scrolls to ${n ? 'them' : 'it'}`, `off the screen ${first}`) }
      const lids = new Map()
      if (!layers().length && !out.some(o => o.kind === 'blank')) for (const e of document.querySelectorAll('button,a[href],[role="tab"]')) {
        if (e.disabled || !live(e)) continue
        const t = document.elementFromPoint(...spotOf(e)); if (t && !e.contains(t) && !t.contains(e) && !t.children.length && !tidy(t.textContent) && !t.closest('button,a,svg') && !t.matches('[class*="scrim"],[class*="fade"]')) lids.set(t, (lids.get(t) || 0) + 1)
      }
      for (const n of lids.values()) if (n > 2) say('covered', `${n} buttons nobody can press: something invisible lies over them`, here)
      say('theme', page.dataset.theme)
      return out
    },
    // words that may be in the colour of what's behind them, with the spot they're on. Sure is only the picture (Window.pale).
    pale: () => {
      const rgb = c => { const m = /^rgba?\(([^)]+)\)$/.exec(c)?.[1].split(/[ ,/]+/).map(Number); return m && (m.length > 3 ? m : [...m, 1]) }
      const light = c => c.slice(0, 3).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0)
      const near = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) < 1.5 }
      const behind = e => { for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p), c = rgb(s.backgroundColor); if (/url\(/.test(s.backgroundImage)) return []; const stops = (s.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(rgb).filter(x => x?.[3] > .6); if (stops.length) return stops; if (c?.[3] > .6) return [c] } return [[255, 255, 255, 1]] }
      const out = []
      for (const e of document.querySelectorAll('h1,h2,h3,h4,b,p,span,small,strong,a,button,label,td,th,li,div')) {
        const t = [...e.childNodes].find(n => n.nodeType === 3 && n.data.trim().length > 1); if (!t || !live(e)) continue
        const ink = rgb(getComputedStyle(e).color), back = ink && ink[3] > .3 ? behind(e) : []; if (!back.length || !back.every(b => near(ink, b))) continue
        const r = document.createRange(); r.selectNodeContents(t); const b = r.getBoundingClientRect(), top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
        if (b.width > 4 && b.height > 6 && b.x >= 0 && b.y >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && top && (e.contains(top) || top.contains(e))) out.push({ text: tidy(t.data).slice(0, 40), what: [...(e.closest('button,a,[role="tab"]') || e).classList].filter(c => c !== 'is-on').join(' ') || e.tagName, box: { x: b.x, y: b.y, width: b.width, height: b.height } })
      }
      return out.slice(0, 5)
    },
  }
}

// ── one window ──
const other = theme => theme === 'dark' ? 'light' : 'dark'
// Trouble a slow copy can cause too. It gets a second try, like a person would give it.
const MAYBE = ['request', 'error', 'loading', 'missing', 'blank', 'elsewhere']
const ENDLESS = 'it never finished loading'
const said = s => s.length > 58 ? s.replace(/\s+\S*$/, '…') : s   // a long name is cut at 60
const place = at => at.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id')
export class Window {
  // was: the window before this one, when that one froze
  constructor(ctx, page, notes, was) {
    Object.assign(this, { ctx, page, notes, done: was?.done || new Set(), told: was?.told || new Set(), toasts: new Map(), standing: [], pages: was?.pages || 0, popups: was?.popups || 0, main: page.theme, slowAt: 0 })
    page.slow = new Set(); page.on('response', async r => { if (r.status() === 500 && (await r.json().catch(() => ({}))).code === '57014') page.slow.add(new URL(r.url()).pathname.split('/').pop()) })
  }
  in(fn, ...a) { return within(this.page.evaluate(([fn, a]) => window.__robot[fn](...a), [fn, a])) }
  // Was the copy too slow for the portal since this step began?
  slow() { return copyWas.slow > this.slowAt || [...this.page.flying.values()].some(t => !t || Date.now() - t > 5000) }
  // Ready: no loader, words on the screen, and nothing asked for that hasn't come back, for a short moment. false = it never was.
  async rest(quiet = 200, ms = 30e3) {
    for (let since = 0, end = Date.now() + ms; Date.now() < end; await sleep(40)) {
      if ([...this.page.flying.values()].some(t => !t || Date.now() - t < 9000) || !await within(this.page.evaluate(loaded)).catch(e => { if (e.frozen) throw e; return false })) since = 0
      else if (!since) since = Date.now()
      else if (Date.now() - since >= quiet) return true
    }
    return false
  }
  // Nothing can be pressed, and it stays that way: for a moment, while a pop-up closes, that's normal.
  async stuck() { for (let i = 0; i < 12; i++) { if (!await this.in('off')) return false; await sleep(250) } return true }
  // Words nobody can read: on a picture of that spot nothing stands out.
  async pale() {
    for (const { text, what, box } of await this.in('pale')) {
      const shot = await within(this.page.screenshot({ clip: box, scale: 'css', animations: 'disabled' })), flat = await within(this.page.evaluate(async src => {
        const i = new Image(); i.src = src; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }).getContext('2d'); c.drawImage(i, 0, 0)
        const d = c.getImageData(0, 0, i.width, i.height).data, all = []; for (let n = 0; n < d.length; n += 4) all.push(.299 * d[n] + .587 * d[n + 1] + .114 * d[n + 2]); return Math.max(...all) - Math.min(...all) < 24
      }, `data:image/png;base64,${shot.toString('base64')}`))
      if (flat) return [{ kind: 'pale', saw: `words nobody can read, they have the colour of what's behind them: "${text}"`, why: `pale ${what}` }]
    }
    return []
  }
  // go to an address: inside the window like a tap on the menu, or with a full load. A crash takes the menu with it, and then a person presses Reload
  async go(at, full = false) {
    this.slowAt = copyWas.slow
    if (full || !this.page.url().startsWith(HOME) || await within(this.page.evaluate(() => !!document.querySelector('.ov-crash')))) { forget(this.page); await this.page.goto(HOME + at, { waitUntil: 'domcontentloaded', timeout: 45e3 }) }
    else await within(this.page.evaluate(at => { history.pushState({ idx: (history.state?.idx || 0) + 1, key: Math.random().toString(36).slice(2, 8) }, '', at); dispatchEvent(new PopStateEvent('popstate', { state: history.state })) }, at))
    this.dirty = false
    return this.rest()
  }
  // what is wrong now. from = where page.blocked stood before the step: a message caused by the guard's own refusal is no failure
  async wrong(from, loaded = true) {
    const p = this.page
    if (p.problems.some(x => x.kind === 'crash')) { await sleep(2200); await this.rest() }   // the page tries once more by itself
    const heard = p.problems.splice(0), seen = await this.in('look'), stopped = p.blocked.slice(from).filter(b => !/fetch-secrets|va_beat/.test(b))
    for (const h of seen.filter(x => x.kind === 'hint')) this.note('a form asked for something', `"${h.saw}" on ${this.name}`)
    const theme = seen.find(x => x.kind === 'theme')?.saw; if (theme !== p.theme) this.note('wrong theme', `${theme}, not ${p.theme}, on ${this.name}${this.last ? ` after "${this.last}"` : ''}`)
    if (!loaded) seen.push({ kind: 'loading', saw: ENDLESS })
    if (await this.stuck()) seen.push({ kind: 'off', saw: 'the whole page is switched off: nothing on it can be pressed', why: 'switched off' })
    seen.push(...await this.pale())
    const mine = x => x.kind === 'error' && (stopped.length || /robot tester never saves/i.test(x.saw)) && (this.note('caused by the guard', `${x.saw} (${[...new Set(stopped)].join(', ')})`), true)
    const list = seen.filter(x => !['hint', 'theme'].includes(x.kind) && !mine(x))
    // One trouble shows in several ways: a crash writes a line and draws a card, and a request that failed makes the page say so. It's told once.
    const asked = heard.filter(h => h.kind === 'request'), card = list.find(x => x.kind === 'crash'), hurt = []
    const crashes = heard.filter(h => h.kind === 'crash').map(h => ({ part: /^\[Part\] (.+?): /.exec(h.saw)?.[1], why: crashWords(h.saw) })).filter((c, i, all) => all.findIndex(o => plain(o.why) === plain(c.why)) === i)
    for (const x of list.filter(x => x.kind === 'part')) { const i = crashes.findIndex(c => c.part === x.why), [c] = i < 0 ? [] : crashes.splice(i, 1); hurt.push({ kind: 'crash', saw: c ? `${x.saw} (${c.why})` : x.saw, why: c?.why || `part ${x.why}`, base: x.saw, bare: !c }) }
    if (card && !crashes.length && !hurt.length) hurt.push({ kind: 'crash', saw: card.saw, why: 'the card', bare: true })
    crashes.forEach((c, i) => hurt.push({ kind: 'crash', saw: card && !i ? `This page ran into a problem (${c.why})` : `an error in ${c.part ? `one part of the page (${c.part})` : 'the page'}: ${c.why}`, why: c.why, base: card && !i ? card.saw : undefined }))
    if (hurt.length) { if (asked.length) hurt[0].saw += `. It also got ${asked.map(h => h.saw).join(' and ')}`; return hurt }
    const shown = asked.length && list.find(x => ['error', 'loading', 'blank'].includes(x.kind))
    return [...list.filter(x => x !== shown), ...asked.map((h, i) => ({ kind: 'request', saw: shown && !i ? `${shown.saw} (${h.saw})` : `a failed request: ${h.saw}`, why: h.saw, toast: i ? undefined : shown?.toast }))]
  }
  note(kind, what) { (this.notes[kind] ??= new Set()).add(`${this.page.who}, ${this.page.size}: ${what}`) }
  // Something this window couldn't check: said at the end, and what the bug list knows about that spot stays there.
  miss(spot, what, small) { this.note('NOT CHECKED', what); this.ctx.skip(`${this.name} on a ${this.page.size}`, spot, small) }
  // A failed request is known by what was asked, wherever it shows; a crash and broken words by the page too; the rest by the button as well. Once a window.
  async fail(x, did, spot) {
    const key = x.kind === 'crash' ? crashKey(this.page.url(), x.why) : x.kind === 'request' ? `request ${plain(x.why)}` : x.why ? `${x.kind} ${place(this.at.split('?')[0])} ${plain(x.why)}` : `${x.kind} ${spot} ${steady(x.saw)}`
    if (x.toast) {   // a message at the bottom of the screen lives on for a few seconds, over the next page too: it's told once
      const was = this.toasts.get(x.toast), fresh = !was || Date.now() - was.at > 60e3; this.toasts.set(x.toast, { spot: fresh ? spot : was.spot, at: Date.now() })
      if (!fresh && was.spot !== spot && x.kind === 'error') return
    }
    const face = x.kind === 'crash' && `face ${place(this.at.split('?')[0])} ${x.base || x.saw}`   // the same crash, seen again without its reason, is told already
    if (this.told.has(key) || (x.bare && this.told.has(face))) return
    this.told.add(key); if (face) this.told.add(face); await this.ctx.fail(this.page, { kind: x.kind, did, saw: x.saw, why: x.why, key })
  }
  // What a page said wrong with itself counts at once. Trouble a slow copy can cause gets one more try: the same again is a failure, and so is
  // one that went away. Only when the copy really was slow just then is it said and not filed.
  async judge(list, did, spot, again) {
    if (!list.length) return
    const maybe = list.filter(x => MAYBE.includes(x.kind)), now = list.filter(x => !maybe.includes(x)), slow = this.slow()
    for (const x of now) await this.fail(x, did, spot)
    if (!maybe.length) return
    if (!await calm()) throw Object.assign(new Error(SLOW), { slow: true })
    const second = (await again()).map(x => maybe.find(m => m.saw.startsWith(`${x.saw} (`)) || x), still = this.slow()   // one of the two may have heard the request behind it too
    for (const x of second) if (!now.some(n => n.saw === x.saw)) { if (still && MAYBE.includes(x.kind)) this.miss(spot, `${did}: ${x.saw}. The copy was slow, twice`); else await this.fail(x, did, spot) }
    for (const x of maybe) if (!second.some(s => (s.kind === x.kind && (s.why || s.saw) === (x.why || x.saw)) || s.saw.startsWith(`${x.saw} (`))) { if (slow) this.note('slow the first time', `${did}: ${x.saw}`); else await this.fail({ ...x, saw: `${x.saw} (it was fine the second time)` }, did, spot) }
  }
  // The same thing in the other theme: nothing is loaded again, so only the look can differ. An error that shows now came late: it's judged like any other.
  async flip(did, spot) {
    if (!this.both) return
    await this.theme(other(this.main))
    const bad = (await this.wrong(this.page.blocked.length)).filter(x => !this.stood(x))
    for (const x of bad.filter(x => !MAYBE.includes(x.kind))) await this.fail(x, did, spot)
    await this.theme(this.main)
    await this.judge(bad.filter(x => MAYBE.includes(x.kind)), did, spot, async () => { const from = this.page.blocked.length, ok = await this.go(this.at, true); await sleep(1000); return this.wrong(from, ok) })
  }
  async theme(t) { await within(this.page.emulateMedia({ colorScheme: t })); this.page.theme = t; for (let i = 0; i < 20; i++) { await sleep(25); if (await within(this.page.evaluate(() => document.documentElement.dataset.theme)) === t) return } }
  async visit([at, name, needs], popups) {
    this.at = at; this.name = name; this.last = ''; this.pages++
    const spot = place(at), did = this.doing = `opened ${name}`, once = async full => { const from = this.page.blocked.length, t = Date.now(), ok = await this.go(at, full), took = Date.now() - t, bad = await this.wrong(from, ok)
      if (ok && took > 8000 && !this.slow()) this.note('took over 8 seconds to open', name)
      const went = new URL(this.page.url()).pathname, asked = at.split('?')[0]; if (went !== asked && !went.startsWith(`${asked}/`)) bad.push({ kind: 'elsewhere', saw: `it opened ${place(went)} instead` })
      for (const css of [needs].flat()) if (css && !bad.length && !await within(this.page.locator(css).filter({ visible: true }).count())) bad.push({ kind: 'missing', saw: `the page opened without ${(/^text=(.+)$|"([^"=]+)"\)$|label="(.+)"\]$/.exec(css)?.slice(1).filter(Boolean).map(t => `"${t}"`)[0]) || 'what should be'} on it` })
      this.standing = bad.flatMap(x => [x.saw, x.base]); return bad }
    await this.judge(await once(false), did, spot, () => once(true))
    if (this.standing.some(s => s?.startsWith(ENDLESS))) return this.miss(spot, `the buttons on ${name}: ${ENDLESS}`)   // every press would wait for it again
    await this.flip(did, spot)
    if (await this.in('layers') === 0 || /person=|saving=|tab=(settings|invite)|[?&]s=|inbounds|clients\/|pipeline\/|calendar\/|agents\/|fulfillment\/|info\//.test(at)) { if (popups) await this.press(spot) } else this.note('was already open', name)
  }
  // Is everything in the menu that must be? Asked on their first page.
  async menu(home, all) {
    await this.go(home); this.at = home; const phone = this.page.size === 'phone', has = phone ? (await this.in('bar')).map(x => x.replace(/, .*/, '')) : (await this.in('menu')).map(x => x.split(/[?#]/)[0])
    for (const x of all.filter(x => !has.includes(x))) await this.fail({ kind: 'menu', saw: phone ? `no "${x}" on the bottom bar` : `no way to ${x} in the menu`, why: `menu ${x}` }, 'looked at the menu', home)
  }
  // Every allowed button on the page, one after another; the page is put back after each.
  async press(spot) {
    const base = await this.in('layers'), top = base > 0
    await this.all(await this.in('list', top), spot, base, top)
  }
  // via: the tab or fold that has to be open for these
  async all(list, spot, base, top, via) {
    const screen = this.at.split('?')[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, ':id').replace(/^(\/recruit\/\w+)\/.*/, '$1')   // the same button on another tab of a page is the same button
    for (const b of list.filter(b => !b.ok)) this.left(b)
    for (const b of list.filter(b => b.ok)) {
      const id = b.frame ? `frame ${b.key}` : `${screen} ${b.key}`
      if (this.done.has(id)) continue
      this.done.add(id)
      await this.one(b, b.frame ? 'every page' : spot, base, top, list, via)
    }
  }
  left(b) { this.notes.left.add(b.name.replace(/\d+/g, '#')) }
  // Was it wrong with the page already? One of the two times may have heard more: the request behind it, or a crash's reason.
  stood(x) { return this.standing.some(s => s && (s === x.saw || s.startsWith(`${x.saw} (`) || x.saw.startsWith(`${s} (`))) }
  // what a press added to that
  async fresh(from) { return (await this.wrong(from, this.loaded)).filter(x => !this.stood(x)) }
  // Presses one button. Returns 'gone' | 'same' | 'changed' | 'layer' | 'page'.
  async tap(b, top) {
    if (!await this.in('mark', b.key, top)) return 'gone'
    this.wasOn = await this.in('on'); this.stopped = this.page.blocked.length
    const was = await this.in('print'), url = this.page.url(), n = await this.in('layers'); this.slowAt = copyWas.slow
    try { await this.page.click('[data-robot]', { timeout: 4000 }) } catch (e) { await this.in('layers'); this.miss(steady(b.spot), `"${b.name}" on ${this.name} could not be pressed (${/intercepts/.test(e.message) ? 'something is on top of it' : 'it did not hold still'})`, true); return 'stuck' }
    this.last = b.name; this.dirty = true; await sleep(60); this.loaded = await this.rest(120, 20e3)
    return await this.in('layers') > n ? 'layer' : this.page.url() !== url ? 'page' : await this.in('print') !== was ? 'changed' : 'same'
  }
  // A press that changed nothing. Already on, or stopped by the guard: fine. Otherwise it gets one more press, like a person would give it.
  async again(b, top, did, at) {
    if (this.wasOn || this.page.blocked.length > this.stopped || /^today$/i.test(b.name)) { this.note('did nothing, and may', `"${b.name}" on ${this.name}`); return 'same' }
    const what = await this.tap(b, top)
    if (what !== 'same') this.note('needed a second press', `"${b.name}" on ${this.name}`); else if (this.page.blocked.length === this.stopped) await this.fail({ kind: 'dead', saw: 'nothing happened', why: steady(b.spot) }, did, at)
    return what
  }
  async one(b, spot, base, top, list, via) {
    const did = this.doing = `opened ${this.name}${via ? `, then "${via.name}",` : ''} and pressed "${said(b.name)}"`, back = async full => { await this.go(this.at, full); if (via) await this.tap(via, top) }, at = `${spot} ${steady(b.spot)}`, url = this.page.url()
    const go = async () => { const from = this.page.blocked.length, what = await this.tap(b, top); return [what, /gone|stuck/.test(what) ? [] : await this.fresh(from)] }
    let [what, bad] = await go()
    if (what === 'gone' && this.dirty) { await back(true); [what, bad] = await go() }   // a button before it changed the page: start over
    if (what === 'gone' || what === 'stuck') return
    this.popups++
    await this.judge(bad, did, at, async () => { await back(true); return (await go())[1] })
    if (what === 'same' && !bad.length) what = await this.again(b, top, did, at)
    if (b.opens && !via && (what === 'changed' || (what === 'page' && new URL(this.page.url()).pathname === new URL(url).pathname))) await this.all((await this.in('list', top)).filter(x => !list.some(y => y.key === x.key)), spot, await this.in('layers'), top, b)
    if (what === 'layer') {   // one step deeper: the tabs and buttons inside it
      await this.flip(did, at)
      const inner = await this.in('list', true), open = await this.in('layers'), reopen = async () => { await this.close(base, null); if (this.page.url() !== url) await back(); return await this.tap(b, top) === 'layer' }
      for (const i of inner.filter(i => !i.ok)) this.left(i)
      if (inner.filter(i => i.ok).length > 20) this.note('more than 20 buttons in one pop-up', `"${b.name}" on ${this.name}`)
      for (const i of inner.filter(i => i.ok).slice(0, 20)) {
        const id = `${b.key} > ${i.key}`; if (this.done.has(id)) continue; this.done.add(id)
        if (await this.in('layers') < open && !await reopen()) break
        let from = this.page.blocked.length, r = await this.tap(i, true)
        if (r === 'gone') { if (!await reopen()) break; from = this.page.blocked.length; r = await this.tap(i, true) }   // the one before it changed what's in the pop-up
        if (r === 'gone' || r === 'stuck') continue
        this.popups++
        const did2 = this.doing = `${did}, then "${said(i.name)}"`, at2 = `${at} ${steady(i.spot)}`
        const bad2 = await this.fresh(from)
        await this.judge(bad2, did2, at2, async () => { await back(true); await this.tap(b, top); const f = this.page.blocked.length; await this.tap(i, true); return this.fresh(f) })
        if (r === 'same' && !bad2.length) r = await this.again(i, true, did2, at2)
        if (r === 'layer' || r === 'changed') await this.flip(did2, at2)
        if (r === 'layer') await this.close(open, did2, at2)
        if (r === 'page') { await back(); if (base === 0) await this.close(0) }
      }
    }
    if (await this.in('layers') > base && await this.close(base, did, at) && await this.stuck()) { await this.fail({ kind: 'off', saw: 'after it closed, nothing on the page could be pressed', why: 'switched off' }, did, at); return back(true) }
    if (this.page.url() !== url || await this.in('layers') !== base) await back(await this.in('layers') !== base)
  }
  // Closes down to n open pop-ups the way a person would: its X, then Escape, then Cancel or Back, then a tap outside.
  async close(n, did, spot) {
    const shut = async () => { for (let i = 0; i < 10; i++) { if (await this.in('layers') <= n) return true; await sleep(40) } return false }
    let dead = false; if (did) this.doing = `${did}, then closed it`
    for (const way of ['x', 'Escape', 'button', 'button', 'outside']) {
      if (await this.in('layers') <= n) return true
      if (way === 'x') { if (!await this.in('x')) continue; const had = await this.in('layers'); await this.page.click('[data-robot]', { timeout: 3000 }).catch(() => {}); if (await shut()) return true; dead = await this.in('layers') >= had; continue }
      if (way === 'Escape') await within(this.page.keyboard.press('Escape'))
      else if (way === 'button') { if (await this.in('closer')) await this.page.click('[data-robot]', { timeout: 3000 }).catch(() => {}) }
      else await within(this.page.mouse.click(4, 4))
      if (await shut()) { if (dead && did) await this.fail({ kind: 'dead', saw: 'its Close button does nothing', why: 'close button' }, did, spot); return true }
    }
    if (await this.in('picks')) this.note('stays until a result is picked', `"${this.last}" on ${this.name}`)
    else if (did) await this.fail({ kind: 'stuck', saw: 'a pop-up that would not close' }, did, spot)
    await this.go(this.at, true); return false
  }
}
const good = ({ data, error }, what) => { if (error) throw Object.assign(new Error(`${what}: ${scrub(error.message)}`), { slow: tired(error) }); return data }
const ago = n => new Date(Date.now() - n * 864e5).toISOString(), day = n => ago(n).slice(0, 10)

// The people a Team Leader must be able to open: one sent a portal who hasn't agreed to share (Marcus), one with nothing, one far along,
// and one who ticked chapters with no course start date.
export async function people(ctx) {
  const { run, db } = ctx, bare = as => make(run, 'recruit', { as, account: false })
  const [{ person: sent }, blank, far, early, eterna] = await Promise.all([ctx.person('recruit'), bare('blank'), bare('far'), bare('early'), bare('eterna')])
  const token = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join(''), chapters = n => Array.from({ length: n }, (_, i) => ({ n: i + 1, end: day(Math.max(0, 4 - Math.floor(i / 3))) }))
  const page = (who, more) => db.from('team_path').insert({ person_id: who.person, team_id: TEAM, email: who.email, token: token(), made_by: TEST_AGENT, reminders: false, hello_at: ago(20), opened_at: ago(1), ...more })
  const done = Object.fromEntries(['course_start', 'exam_booked', 'fingerprints_booked', 'exam_passed', 'license', 'fingerprints_done', 'npn_issued', 'eterna'].map(k => [k, { at: ago(1), by: 'Robot' }]))
  // no exam result and a fresh start date: either one would ring the test leaders' phones
  good(await db.from('team_people').update({ done, npn: '20010046', states: ['TX', 'OK'], dates: { course_start: day(4) } }).eq('id', far.person).eq('team_id', TEAM), 'far along')
  good(await page(far, { info: { first: 'Robot', last: 'Far', street: '1 Test St', city: 'Austin', state: 'TX', zip: '78701', npn: '20010046' }, agreed_at: ago(2), agreed_words: 'Robot test', course: { at: ago(3), final: 'passed', list: chapters(12) } }), 'far along page')
  good(await page(early, { course: { at: ago(1), list: chapters(3) } }), 'early page')
  // P1289: the way the door adds somebody who's only in Eterna: set aside, with what they sold
  // a last name of their own: a name like a Team Leader's stays off Team on Pay (P1286), and everybody else here has the run's word. clean.sql still finds it
  good(await db.from('team_people').update({ name: 'Robot Eterna Kettle', out: 'eterna', eterna_new: ago(1), eterna_seen: { contracting: ago(1) }, step: 'selling', program: 'Limitless', states: ['TX'] }).eq('id', eterna.person).eq('team_id', TEAM), 'from Eterna')
  good(await db.from('save_policies').insert({ team_id: TEAM, person_id: eterna.person, key: `RBW${run.id}`.toUpperCase(), num: `RB-W-${run.id}`, first: 'Robot Uma', last1: 'K', carrier: 'Americo', product: 'Robot Term', st: 'TX', ap: 1440, word: 'Active', cls: 'ok', cls_on: day(3), sold_on: day(9), times: 0, worst: 0 }), 'their policy')
  return { sent, blank: blank.person, far: far.person, early: early.person, eterna: eterna.person }
}
// Policies the full agent must save, so Clients and the leader's Agents page have some.
async function saving({ db, track }, who) {
  let [me] = good(await db.from('team_people').select('id').eq('agent_id', who.id).eq('team_id', TEAM), 'their Tracker row')
  if (!me) { me = good(await db.from('team_people').insert({ team_id: TEAM, agent_id: who.id, name: who.name, step: 'contracting' }).select('id').single(), 'their Tracker row'); track('team_people', me.id) }   // the portal makes it when a leader opens the Tracker
  const one = (first, cls, d) => ({ team_id: TEAM, person_id: me.id, key: `robot ${who.id} ${first}`, first, last1: 'R', carrier: 'Americo', st: 'TX', ap: 900, cls, cls_on: day(d), open_on: day(d), moved_at: ago(d) })
  good(await db.from('save_policies').insert([one('Lou', 'missed', 1), one('Mia', 'lapsed', 9)]), 'policies that need saving')
}
// A VA with work: four clients handed to them (a call to make, one coming up, one nobody answered, one done), two client requests, two weeks of
// shifts, a message and a payout. A test account would see sample pages, so it's marked as a real one here.
async function work(ctx, va) {
  const { run, db } = ctx, owner = await ctx.person('full'), soon = h => new Date(Date.now() + h * 36e5).toISOString()
  good(await db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')
  const hand = { fulfillment_assigned: true, assigned_fulfillment_id: va.id, replaced_old_policy: true, fulfillment_stage: 'Pending', is_sample: false }, client = (first, more) => addClient(run, owner, { first, ...hand, ...more })
  const [kit] = await Promise.all([client('Kit', { scheduled_call_at: soon(2) }), client('Liv', { scheduled_call_at: soon(26) }), client('Max', { scheduled_call_at: soon(-20), last_call_outcome: 'no_answer', last_call_at: soon(-19), call_attempts: 1 }),
    client('Noa', { scheduled_call_at: soon(-48), fulfillment_stage: 'Complete', fulfillment_completed_at: soon(-47), cancellation_confirmation: 'ROBOT1' })])
  const monday = -((new Date().getUTCDay() + 6) % 7)
  await Promise.all([
    db.from('servicing_tasks').insert([{ agent_id: owner.id, policy_id: kit, kind: 'payment_change', status: 'requested', requested_by: 'agent', due_at: soon(5), note: 'Robot test' }, { agent_id: owner.id, policy_id: kit, kind: 'review_call', status: 'scheduled', requested_by: 'system', due_at: soon(30) }]),
    db.from('va_shifts').upsert(Array.from({ length: 14 }, (_, i) => i).filter(i => i % 7 < 5).map(i => ({ va_id: va.id, shift_date: day(-(monday + i)), starts: '08:00', ends: '18:00', tz: 'America/Chicago' })), { onConflict: 'va_id,shift_date', ignoreDuplicates: true }),
    db.from('policy_messages').insert({ policy_id: kit, sender_id: owner.id, sender_name: owner.name, sender_role: 'agent', body: 'Robot test: can you call them after 3?' }),
    db.from('fulfillment_payouts').upsert({ rep_id: va.id, period_start: day(-(monday - 7)), period_end: day(-(monday - 1)), hours: 40, amount_cents: 24000, status: 'approved', cancels: 1 }, { onConflict: 'rep_id,period_start', ignoreDuplicates: true }),
  ]).then(all => all.forEach((r, i) => good(r, `VA work ${i + 1}`)))
  return Object.assign(va, { client: kit })
}
// What the admin opens: Felix and Val, the copy's own made-up people, one lead and one client of Felix's, and a bug report a robot sent. P1285: everybody the
// admin can see on the copy is on our team, and opens inside Our team (OURS), so nobody is opened on a page of their own.
async function desk(ctx, admin) {
  const { db } = ctx, agent = 'c0c0c0c0-0000-4000-8000-000000000011', first = async (table, col) => good(await db.from(table).select('id').eq(col, agent).order('id').limit(1).single(), `one of ${table}`).id, who = await ctx.person('full')
  const bug = good(await db.from('bug_reports').insert({ reporter_id: who.id, description: 'Robot test: the page is blue', page_url: `${HOME}/agent` }).select('id').single(), 'bug report').id
  good(await db.from('retention_teams').upsert({ team_id: good(await db.rpc('agent_team_ours'), 'our team'), is_on: true }, { onConflict: 'team_id' }), 'Retention, on for our team as it is on live')
  return Object.assign(admin, { agent, va: 'c0c0c0c0-0000-4000-8000-000000000002', lead: await first('leads', 'assigned_rep_id'), client: await first('policies', 'agent_id'), bug })
}

const ORDER = ['visitor', 'recruit', 'va', 'admin', 'full', 'empty', 'leader'], HOMES = ['/agent', '/recruit', '/fulfillment', '/admin']
const PAGES = { visitor: [() => OUT, () => OUT], recruit: [() => RECRUIT, () => RECRUIT], va: [VA_DESK, VA_PHONE], admin: [BOSS_DESK, BOSS_PHONE], full: [DESK, PHONE], empty: [DESK, PHONE], leader: [DESK, PHONE] }
// The new agent has no Servicing: Clients and Submit a policy say something else then.
const bare = async (ctx, who) => good(await ctx.db.from('profiles').update({ has_servicing: false }).eq('id', who.id), 'no Servicing')
const SETUP = { va: work, admin: desk, full: saving, empty: bare }
export async function walk(ctx, { kinds = ORDER, sizes = ['computer', 'phone'], themes = ['light', 'dark'], pages } = {}) {
  const notes = { left: new Set() }, began = Date.now(), ready = {}; let nPages = 0, nPop = 0, seenAny = false, team, helloed = false
  const wanted = list => !pages ? list : list.filter(([at]) => pages.some(p => p.includes('?') ? at === p : at.split('?')[0] === p || (!HOMES.includes(p) && at.startsWith(`${p}/`))))
  const person = kind => ready[kind] ??= (async () => { const who = await ctx.person(kind); await SETUP[kind]?.(ctx, who); return who })().catch(e => { delete ready[kind]; throw e })
  const listFor = async (kind, size, who) => {
    const own = PAGES[kind][size === 'phone' ? 1 : 0](who)
    if (kind !== 'leader') return wanted(own).map(p => [p, true])
    // a leader's own pages are the agent's, already pressed all over by the two agents: here they are only opened
    team ??= Promise.all([people(ctx), person('full')]).then(([p]) => p, e => { team = null; throw e })
    return [...wanted(TEAMS(await team)).map(p => [p, true]), ...wanted(own.filter(([at]) => !at.startsWith('/agent/team'))).map(p => [p, false])]
  }
  const window_ = async (kind, size) => {
    const out = kind === 'visitor', who = out ? null : await person(kind), list = await listFor(kind, size, who), t = Date.now()
    if (!list.length) return
    seenAny = true
    const best = size === 'phone' ? 'dark' : 'light', main = themes.includes(best) ? best : themes[0]
    let w; const before = ctx.problems.length
    const start = async () => {
      const page = await ctx.open(who, { path: null, wide: size === 'phone' ? 390 : 1280, theme: main, pref: 'system', ...(out && { allow: [OUT_ASKS] }) }); await page.addInitScript(inside, RULES)
      w = new Window(ctx, page, notes, w); w.both = themes.length > 1 && !ctx.quick
    }
    const each = async (x, popups) => {
      try { await w.visit(x, popups) } catch (e) {
        if (e.frozen) { await w.fail({ kind: 'frozen', saw: FROZE }, w.doing, place(x[0])); await w.page.leave(); await start(); return w.go(list[0][0][0], true) }
        if (w.page.isClosed() || e.slow) throw e
        w.miss(place(x[0].split('?')[0]), `${x[1]}: the robot tripped (${scrub(e.message).slice(0, 160)})`); await w.theme(main); await w.go(x[0], true)
      }
    }
    await start()
    try {
      if (kind === 'recruit') {   // the hello they see the first time, then as someone who has tapped "Let's start". Without that tap every page is only the hello
        if (!pages) await each(['/recruit/today', 'their portal for the first time'], false)
        if (!helloed) { helloed = true; good(await ctx.db.from('team_path').update({ hello_at: new Date().toISOString() }).eq('person_id', who.person), 'hello') }
        await w.go('/recruit/today', true)
      }
      for (const [x, popups] of list) await each(x, popups)
      if (!pages && !out) await w.menu(list[0][0][0], MENU[kind][size === 'phone' ? 1 : 0].split(size === 'phone' ? ', ' : ' '))
      // a page in the menu that isn't on the list above is walked too, so a new one is never missed
      if (!pages) for (const at of await w.in('menu')) if (!list.some(([[a]]) => at.split('?')[0] === a.split('?')[0] || (!HOMES.includes(a) && at.startsWith(`${a.split('?')[0]}/`)))) { w.note('new in the menu', at); await each([at, at], true) }
      const n = ctx.problems.length - before
      ctx.log(`${n ? 'BAD ' : 'ok  '} ${kind}, ${size}: ${w.pages} pages, ${w.popups} buttons, ${w.both ? 'light and dark' : main} (${Math.round((Date.now() - t) / 1000)} s)`)
    } finally { nPages += w.pages; nPop += w.popups; await w.page.leave() }
  }
  // One kind of person that can't be walked, because making it failed or the copy stayed slow, doesn't stop the others.
  let whole = true
  for (const kind of ORDER.filter(k => kinds.includes(k))) for (const size of sizes) {
    await ctx.breather()
    if (ctx.over()) return { pages: nPages, popups: nPop, whole: false }
    try { await window_(kind, size) } catch (e) { if (ctx.over()) continue; whole = false; ctx.skip(`the rest of ${kind} on a ${size}`); ctx.log(`SKIP ${kind}, ${size}: ${e.slow ? SLOW : scrub(e.stack || e.message).slice(0, 400)}`) }
  }

  const said = Object.entries(notes).filter(([k]) => k !== 'left').flatMap(([k, v]) => [...v].map(x => `${k}: ${x}`))
  for (const x of said.filter(x => /^(NOT CHECKED|new in the menu|slow the first|took over|wrong theme|more than)/.test(x))) ctx.log(`  note, ${x}`)
  mkdirSync(RUNS, { recursive: true }); writeFileSync(join(RUNS, 'not-pressed.txt'), [...notes.left].sort().join('\n')); writeFileSync(join(RUNS, 'notes.txt'), said.join('\n'))
  ctx.log(`Walk: ${nPages} pages, ${nPop} buttons, ${Math.round((Date.now() - began) / 1000)} s. ${notes.left.size} kinds of button left alone (.robot/not-pressed.txt), ${said.length} notes (.robot/notes.txt).${ctx.quick ? ' Quick: the second theme was not looked at.' : ''}`)
  if (!seenAny && whole) throw new Error(`No page called ${pages?.join(', ')} for ${kinds.join(', ')}`)
  return { pages: nPages, popups: nPop, whole }
}
