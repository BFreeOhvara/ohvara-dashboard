// P1132 — the approved legal wording: attestation p1132-v1 (server and portal say the same words), the agency owner's
// agreement (required, saved by agency_start) and the agent's joining notice.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { REACT_ATTEST, REACT_ATTEST_VERSION } from './lib/reactivation.js'
import { OWNER_AGREEMENT, OWNER_AGREEMENT_VERSION, joinNotice, startErrors, START_REFUSAL } from './lib/agency1131.js'

const sql = fs.readFileSync(new URL('../supabase/migrations/310_p1132_legal.sql', import.meta.url), 'utf8')

test('attestation: call and text, version p1132-v1, same words on the server', () => {
  assert.equal(REACT_ATTEST, 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Kinward Protection call and text them for me, and I’m responsible for this list.')
  assert.equal(REACT_ATTEST_VERSION, 'p1132-v1')
  assert.ok(sql.includes(REACT_ATTEST.split('. ')[1]), 'migration stores the new sentence')
  assert.ok(sql.includes("'p1132-v1'"))
})

test('owner agreement: approved words, required, saved with the version', () => {
  assert.ok(OWNER_AGREEMENT.startsWith('I’m starting an agency on Ohvara.'))
  assert.ok(OWNER_AGREEMENT.endsWith('licensed for the states they work in.'))
  assert.equal(OWNER_AGREEMENT_VERSION, 'p1132-v1')
  assert.ok(sql.includes(OWNER_AGREEMENT.replace(/'/g, "''")), 'server keeps the same words')
  assert.ok(startErrors({ name: 'Summit', npn: '1', size: '1-5' }).agree)
  assert.ok(sql.includes("hint = ''agree''") && START_REFUSAL.agree)
})

test('joining notice names the team twice and the owner', () => {
  assert.equal(joinNotice('Summit Life Group', 'Dana'),
    'You’re joining Summit Life Group. Agency prices replace your current prices from your next bill. Dana may pay for some products for you; you’ll see “Paid by Summit Life Group” on anything they pay for, and you pay for everything else. If you leave, public prices apply from your next bill.')
  assert.match(joinNotice('', ''), /^You’re joining this agency\. .* The owner may pay/)
})
