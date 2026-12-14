// P1180 — Your to-dos: at most 4, See all (N) past 4, nothing scrolls inside the card · Billing: one Products list of
// banners (in colour when you have it, grayed when not), Team with Request to join our team.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('to-dos: four at most on desktop, web phone and phone app; See all (N) only past four; no inner scroll', () => {
  const ov = src('./template/screens/Overview.jsx')
  assert.match(ov, /const TODOS_SHOWN = 4/)
  assert.match(ov, /needs\.now\.slice\(0, TODOS_SHOWN\)\.map/)
  assert.match(ov, /<NeedRows items=\{needs\.now\}/)
  assert.match(src('./template/m/MOverview.jsx'), /allNeeds\.length > 4 && <button[^\n]*See all \(\{allNeeds\.length\}\)/)
  assert.match(src('./template/m/AHome.jsx'), /items\.length > 4 && <button[^\n]*See all \(\{items\.length\}\)/)
  const css = src('./template/p1180.css') + src('./template/p1173.css')
  assert.doesNotMatch(css, /fx-ncards[^}]*overflow-y: auto/)
  assert.match(css, /fx-ovl-needs \.fx-ncards \{ overflow: hidden; \}/)
  assert.match(css, /grid-template-rows: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(css, /@container \(max-height: 300px\)/) // never a cut-off second row
})

test('Billing: Products banners in order, the old Uploaded leads / Team / Add a product sections are gone', () => {
  const b = src('./template/screens/Billing.jsx')
  const order = ['dialer', 'leads', 'servicing', 'team'].map(k => b.indexOf(`<Banner k="${k}"`))
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])))
  assert.doesNotMatch(b, /title="Uploaded leads"|aria-label="Add a product"|className="fx-tile fx-s12 b48-team"/)
  assert.match(b, /aria-label="Weekly"/); assert.match(b, /aria-label="Monthly"/); assert.match(b, /aria-label="Charges"/)
  const ban = src('./template/Products1180.jsx')
  assert.match(ban, /is-on is-fill is-\$\{tone\}/)
  assert.match(ban, /'is-off'/)
  const m = src('./template/m/ABilling.jsx')
  const po = ['dialer', 'leads', 'servicing', 'team'].map(k => m.indexOf(`<PBan k="${k}"`))
  assert.ok(po.every((x, i) => x > 0 && (i === 0 || x > po[i - 1])))
  assert.doesNotMatch(m, /title="Your team"|'Add a product'/)
})

test('Team: on a team = in colour; no team = Request to join our team (once) + Start your own team', () => {
  const b = src('./template/screens/Billing.jsx')
  assert.match(b, /const teamOn = teamTab\.show \|\| !!team \|\| !!\(real && myTeam\?\.team\)/)
  const j = src('./template/teamJoin1180.jsx')
  assert.match(j, /Request sent, we’ll reach out to get you contracted/)
  assert.match(j, /if \(request \|\| busy\) return/) // never twice while pending
  assert.match(j, /TEAM\.requestJoin\(ours\?\.id\)/) // P1155's request: admins get it (P1165)
  assert.match(j, />Request to join our team</)
  assert.match(j, /'Start my team again' : 'Start your own team'/)
  assert.match(j, /canPay && !locked/)
})

test('sample ?todos=N previews N to-dos', () => {
  assert.match(src('./template/data/index.js'), /const capTodos = now =>/)
})
