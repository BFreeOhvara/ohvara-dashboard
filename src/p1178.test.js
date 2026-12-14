// P1178: one Dialer. Every link to it opens Leads › Dialer; the old address redirects there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { paths, SHELL_ROUTES, isShellPath, tabOf } from './template/paths.js'
import { pickLeadsTab, showsDialer, keepLeadsTab, forgetLeadsTab } from './template/leadsTabs1147.js'
import { routeOf } from './template/m/appModel.js'
import { appLink } from './lib/notifications.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('the Dialer link is Leads with the Dialer tab', () => {
  assert.equal(paths.dialer(), '/agent/leads?tab=dialer')
  const [path, query] = paths.dialer().split('?')
  assert.equal(tabOf(path), 'leads')
  assert.equal(pickLeadsTab(new URLSearchParams(query), null), 'dialer')
  // the phone app opens the Leads tab, not a separate screen
  assert.equal(routeOf(path, `?${query}`).tab, 'leads')
  assert.equal(routeOf(path, `?${query}`).sub, null)
})

test('the rail button lights only while the Dialer tab shows', () => {
  forgetLeadsTab()
  assert.ok(showsDialer('/agent/leads', '?tab=dialer', 'u1'))
  assert.ok(!showsDialer('/agent/leads', '', 'u1'))
  assert.ok(!showsDialer('/agent/leads', '?tab=all', 'u1'))
  assert.ok(!showsDialer('/agent/calendar', '?tab=dialer', 'u1'))
  keepLeadsTab('u1', 'dialer') // a lead opened from the Dialer tab keeps it behind the drawer
  assert.ok(showsDialer('/agent/inbounds/abc', '', 'u1'))
  forgetLeadsTab()
})

test('old addresses still land on it: bookmarks, emails, pushes, notification rows', () => {
  assert.ok(isShellPath(SHELL_ROUTES.dialer)) // the agent shell still answers /agent/dialer, with a redirect
  assert.match(read('./template/AgentShell.jsx'), /path=\{SHELL_ROUTES\.dialer\} element=\{<ToDialer /)
  assert.match(read('./App.jsx'), /path="\/dialer" element=\{<Navigate to="\/agent\/leads\?tab=dialer" replace \/>\}/)
  for (const l of ['/dialer', '/agent/dialer']) assert.equal(appLink(l, 'agent'), '/agent/leads?tab=dialer')
})

test('no second Dialer page is left', () => {
  for (const f of ['./template/AgentShell.jsx', './template/TemplateApp.jsx', './template/m/MobileFrame.jsx']) {
    assert.ok(!/<DialerPage/.test(read(f)), f)
  }
})
