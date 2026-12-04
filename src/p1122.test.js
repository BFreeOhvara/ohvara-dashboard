// P1122 — callbacks to the AI's number: Retell's inbound webhook → core.inbound().
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as core from '../supabase/functions/ai-caller/core.ts'
import { retellPrompt } from '../supabase/functions/ai-caller/retellSpec.js'

const env = { now: () => Date.parse('2026-12-03T22:00:00Z'), from: '+14698968416', words: { opening: 'Hi {first}, this is Max with Kinward about {product}.' } }
const LEAD = { id: 'L1', first: 'Dana', phone: '+15125550100', state: 'TX', tz: 'America/Chicago', need: null, age: '45-54', homeowner: true, mortgage: '200-300k', product: null, test: null }
function store(over = {}) {
  const log = { calls: [], unknown: [], voices: [] }
  const s = {
    log,
    live: async () => ({ on: true, maxSecs: 300 }),
    voiceAgents: async () => ({ hope: { agent_id: 'ag_h' }, mark: { agent_id: 'ag_m' } }),
    voiceCounts: async () => ({ hope: 3, mark: 1 }),
    leadVoice: async () => null,
    setVoice: async (id, v) => { log.voices.push([id, v]) },
    lead: async id => (id === 'L1' ? LEAD : null),
    inboundLead: async phone => (phone === LEAD.phone ? { lead_id: 'L1', agent_id: 'A1' } : null),
    inboundCall: async (l, a, p) => { log.calls.push([l, a, p]); return 'C9' },
    inboundUnknown: async (phone, p) => { log.unknown.push([phone, p]) },
    ...over,
  }
  return s
}

test('a known lead: their call row, greeted by name, the AI speaks first, no voicemail', async () => {
  const s = store()
  const r = await core.inbound(s, env, { providerCallId: 'call_x', from: LEAD.phone, to: '+14698968416' })
  const ci = r.call_inbound
  assert.deepEqual(s.log.calls, [['L1', 'A1', 'call_x']])
  assert.deepEqual(ci.metadata, { call_id: 'C9' })
  assert.equal(ci.override_agent_id, 'ag_m') // fewest first calls
  assert.deepEqual(s.log.voices, [['C9', 'mark']])
  assert.equal(ci.dynamic_variables.inbound, 'yes')
  assert.equal(ci.dynamic_variables.leave_voicemail, 'no')
  assert.equal(ci.dynamic_variables.first_name, 'Dana')
  assert.equal(ci.dynamic_variables.form_state, 'TX')
  assert.equal(ci.dynamic_variables.callback_number, '469-896-8416')
  assert.match(ci.dynamic_variables.opening, /^Thanks for calling Kinward Protection, this is \w+\. Is this Dana\?$/)
  assert.equal(ci.agent_override.retell_llm.start_speaker, 'agent')
  assert.equal(ci.agent_override.retell_llm.begin_message, ci.dynamic_variables.opening)
  assert.ok(Object.values(ci.dynamic_variables).every(v => typeof v === 'string'))
})

test('a known lead keeps the voice from our earlier call', async () => {
  const s = store({ leadVoice: async () => 'hope' })
  const r = await core.inbound(s, env, { providerCallId: 'call_y', from: LEAD.phone, to: '+14698968416' })
  assert.equal(r.call_inbound.override_agent_id, 'ag_h')
})

test('an unknown number: admins told, no call row, generic greeting', async () => {
  const s = store()
  const r = await core.inbound(s, env, { providerCallId: 'call_z', from: '+12145550000', to: '+14698968416' })
  const ci = r.call_inbound
  assert.deepEqual(s.log.unknown, [['+12145550000', 'call_z']])
  assert.deepEqual(s.log.calls, [])
  assert.deepEqual(ci.metadata, {})
  assert.equal(ci.dynamic_variables.inbound, 'unknown')
  assert.match(ci.dynamic_variables.opening, /Who do I have the pleasure of speaking with\?$/)
})

test('outbound calls carry inbound "" and the prompt explains all three cases', () => {
  assert.equal(core.callVars(LEAD, env, 'Hope', '+14698968416').inbound, '')
  const p = retellPrompt()
  assert.match(p, /If \{\{inbound\}\} is "yes"/)
  assert.match(p, /If \{\{inbound\}\} is "unknown"/)
  assert.match(p, /If \{\{inbound\}\} is empty/)
})
