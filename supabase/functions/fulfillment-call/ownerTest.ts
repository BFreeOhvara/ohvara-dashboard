// fulfillment-call, P1279 — "Tests that need you" (Admin): one tap by the person whose test it is, and their own phone rings.
//   test_ready   could it go right now? Rings nobody. Asks Twilio whether the robot's number is still ours and still answers by itself.
//   test_call    I'm ready: the same Call an agent makes (agentCall.ts ringAgent, then help-voice), from the made-up team's leader to the robot.
// Which phone and which number come from the database (owner_test_setup), never from the browser. A second tap while a call is going gets that
// same call back. It ends by itself after 5 minutes. The page reads how it went from Ohvara's own records (owner_tests).
import type { Twilio } from './core.ts'
import { AGENT_WORDS, Refused, ringAgent, type AgentEnv, type AgentStore, type Begin } from './agentCall.ts'

export const OWNER_ACTIONS = ['test_ready', 'test_call'] as const
export const MAX_SECS = 300
const TESTS = ['real_call']

export interface OwnerStore {
  target(adminId: string, test: string): Promise<{ ok: boolean; reason?: string; robot?: string }>        // owner_test_target
  begin(adminId: string, test: string): Promise<Begin & { already?: boolean; run_id?: string }>           // owner_test_begin
}

const WORDS: Record<string, string> = {
  not_set_up: 'This test rings one person\'s own phone, and it isn\'t set up for yours.',
  cell_changed: 'The made-up team\'s verified phone isn\'t yours any more, so nothing was called. Tell Claude.',
  no_robot: 'The robot this test calls is gone. Tell Claude.',
  not_ours: 'The robot\'s number isn\'t Ohvara\'s any more, so there\'s nothing safe to call. Tell Claude.',
  silent: 'The robot\'s number has nothing on it that answers. Tell Claude.',
  unknown: 'The phone company didn\'t answer. Try again in a minute.',
  busy: 'The last test call hasn\'t closed yet. Try again in 10 minutes.',
}
const no = (why: string, status = 409): never => { throw new Refused(WORDS[why] || AGENT_WORDS[why] || 'The test can\'t start now.', status, why) }

// Only a number that is in our own Twilio account today, with something on it that answers by itself. Not one of ours that rings people.
export async function robotState(twilio: Twilio, robot: string, helpUrl: string): Promise<'ok' | 'not_ours' | 'silent' | 'unknown'> {
  const res = await twilio('GET', `/IncomingPhoneNumbers.json?${new URLSearchParams({ PhoneNumber: robot })}`).catch(() => null)
  if (!res || res.status >= 400 || !Array.isArray(res.data?.incoming_phone_numbers)) return 'unknown'
  const n = res.data.incoming_phone_numbers.find((x: any) => x.phone_number === robot)
  if (!n) return 'not_ours'
  const url = String(n.voice_url || '')
  return n.trunk_sid || !url || url.startsWith(helpUrl) ? 'silent' : 'ok'
}

export async function actOwner(store: OwnerStore, agents: AgentStore, twilio: Twilio, env: AgentEnv, userId: string, body: any) {
  if (await agents.role(userId) !== 'admin') throw new Refused('Only admins can run this.', 403, 'not_admin')
  const test = String(body?.test ?? '')
  if (!TESTS.includes(test)) throw new Refused('Unknown test', 400)
  if (!(await agents.voiceLive())) throw new Refused('Calling through Kinward isn\'t on.', 409, 'voice_off')
  if (!env.configured) throw new Refused('Calling isn\'t set up yet.', 503, 'not_configured')
  const t = await store.target(userId, test)
  if (!t.ok) no(t.reason || 'not_set_up', t.reason === 'not_admin' ? 403 : 409)
  const state = await robotState(twilio, t.robot!, env.helpUrl)
  if (state !== 'ok') no(state, state === 'unknown' ? 502 : 409)
  if (body.action === 'test_ready') return { ok: true }

  const b = await store.begin(userId, test)
  if (!b.ok) no(b.reason || 'refused')
  if (b.already) return { ok: true, already: true, run_id: b.run_id }
  if (b.client_phone !== t.robot) {   // the number checked above is the only one it may call
    await agents.saveAgentCall(b.call_id!, { status: 'ended', end_reason: 'ring_failed', ended_at: new Date().toISOString() })
    no('no_robot')
  }
  await ringAgent(agents, twilio, env, b, { TimeLimit: String(MAX_SECS) })
  return { ok: true, run_id: b.run_id }
}
