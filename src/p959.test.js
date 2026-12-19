// P959 — "Your own leads": the name, sold leads without Servicing, Billing with $0s, no founding price.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PRODUCTS, canServe, navFor } from './lib/products.js'

const read = f => readFileSync(f, 'utf8')

test('the product is "Your own leads" with its one line', () => {
  assert.equal(PRODUCTS.reactivation.label, 'Your own leads')
  assert.equal(PRODUCTS.reactivation.line, "Got your own leads? Import them and we'll text every one for you.")
})

test('only Your own leads = no servicing: sold leads stay on the board; P1114b: Clients still shows (Start Servicing)', () => {
  assert.equal(canServe(['reactivation']), false)
  // P1116: Leads no longer includes servicing, so Leads alone keeps sold leads on the board too.
  assert.equal(canServe(['leads']), false)
  assert.equal(canServe(['leads', 'servicing']), true)
  assert.equal(canServe(['servicing', 'reactivation']), true)
  assert.equal(canServe(undefined), false) // P1179: unknown picks = no Servicing
  assert.equal(navFor(['reactivation']).has('clients'), true)
  assert.equal(navFor(['reactivation']).has('leads'), true)
})

test('no reactivate wording on the agent screens', () => {
  for (const f of ['src/template/screens/Leads.jsx', 'src/template/Reactivate.jsx', 'src/template/Products955.jsx', 'src/components/agent/SignupCheckout.jsx', 'src/components/agent/AddServicingCard.jsx']) {
    const s = read(f).split('\n').filter(l => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join('\n')
    assert.doesNotMatch(s.replace(/import .*\n/g, '').replace(/[A-Za-z_.']*[Rr]eactivat[A-Za-z_']*/g, ''), /[Rr]eactivat/, f)
  }
  assert.match(read('src/template/screens/Leads.jsx'), />Import leads<\/button>/)
})

test('Billing shows only the products the agent has, with an Add row for each of the rest (P1148)', () => {
  const b = read('src/template/screens/Billing.jsx')
  // P1148 (Brayden, Dec 11): no $0 tiles for what they don't use: each product is its own section, Add rows for the rest.
  // P1180: one Products list, a banner per product in a fixed order (in colour when they have it, grayed when not)
  const order = ['dialer', 'leads', 'servicing', 'team'].map(k => b.indexOf(`<Banner k="${k}"`))
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), String(order))
  assert.match(b, /aria-label="Weekly"/, 'P1157: the Dialer + Text campaign is the Weekly section')
  assert.match(b, /aria-label="Products"/)
  assert.doesNotMatch(b, /aria-label="Add a product"|<Product k=/)
  assert.doesNotMatch(b, /Not on your plan|function NotOn/)
})

test('a sold lead without Servicing has no Submit and no to-do', () => {
  const o = read('src/template/LeadOutcome.jsx')
  // P1126: with Servicing Sold goes straight to Submit (one Sold flow); without it, the Marked sold sheet.
  assert.match(o, /how === 'sold' && serve\) \{ (call\?\.onSubmitSold\?\.\(\); )?onClose\(\); go\(paths\.submit/)
  assert.match(o, /if \(sold\) \{/)
  const l = read('src/template/screens/Leads.jsx')
  assert.match(l, /serve && lead\.stage === 'sold' && !lead\.submitted/)
})

test('no founding price anywhere in the portal source', () => {
  for (const f of ['src/template/screens/Billing.jsx', 'src/components/agent/SignupCheckout.jsx', 'src/adminshell/screens/Settings.jsx', 'src/adminshell/screens/Agents.jsx', 'src/lib/priceBook.js', 'src/lib/leadSpend.js']) {
    const s = read(f).split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')
    assert.doesNotMatch(s, /founding/i, f)
  }
})
