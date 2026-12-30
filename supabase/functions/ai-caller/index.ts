// ai-caller — P892, AI speed to lead. The logic is core.ts (rules in rules.js); this file wires Deno: who may call,
// the service-role store, the provider adapter and the agent push (P880's builders).
//
// NOT DEPLOYED. Deploy only after Brayden picks and pays for a provider and approves the consent wording and the
// opening line (hard stops). Deploy WITHOUT jwt verification (pg_net, the provider and Twilio call it; every action
// checks its own secret):
//   npx.cmd supabase functions deploy ai-caller --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
// Secrets: AI_PROVIDER (retell | vapi; unset = not connected, every lead goes to a VA), AI_WEBHOOK_SECRET
// (the provider sends it as ?k= on our webhook URL), AI_FROM_NUMBER (the fallback Kinward caller ID; P916: each lead's
// agent's Kinward number is used when the pool has one), and
// P1122: AI_FROM_NUMBER is Ohvara's Twilio number +14698968416, imported into Retell over the Twilio SIP trunk
// kinward-ai-calls (twilioSip.ts), so its SHAKEN/STIR, Voice Integrity and CNAM cover AI calls; callbacks to it reach
// core.inbound() through Retell's inbound webhook (event call_inbound on the ?k= URL).
// per provider (P902: no bridge number any more, the AI never hands a new lead to a VA):
// RETELL_API_KEY + RETELL_AGENT_ID, or VAPI_API_KEY + VAPI_ASSISTANT_ID + VAPI_PHONE_NUMBER_ID.
// Plus the push keys notify-push uses (APNS_*, FCM_SERVICE_ACCOUNT). Needs migrations p892 then p902 (and p880, p882,
// p889).
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, inbound, ALL_DAY, type Store, type CheckRow } from './core.ts'
import { noProvider, retell, vapi, type Provider } from './providers.ts'
import { isCron } from '../_shared/cronAuth.ts'
import { sendersFromEnv } from '../notify-push/senders.ts'
import { checkPush, clearPush, sendAll } from '../notify-push/transfer.ts'
import { retellVoices, retellSetup, retellNumber, retellNumbers, retellCall, retellChat, retellSplit, retellSplitCheck, retellImport, retellDeleteNumber, retellInbound } from './retellAdmin.ts'
import { SIP, credSets, sipStatus, sipSetup, sipAttach, sipDebug, sipGeo } from './twilioSip.ts'
import { retellPrompt } from './retellSpec.js'

const env = (k: string) => Deno.env.get(k) ?? ''
const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'))
const senders = sendersFromEnv()

// DRAFT words (src/lib/aiCaller.js DRAFT_WORDS) until Brayden approves them; the provider's agent prompt holds the rest.
// The transfer beats' words (check, connecting, bounce, hold) live in rules.js TRANSFER_WORDS (P903).
const WORDS = {
  // P940 (Brayden, Nov 10): who it is and why it's calling, no small talk.
  opening: 'Hey {first}, this is Max, the virtual assistant with Kinward Protection. I’m calling about the {product} coverage you looked at.', // P1016: {product} = the lead type
}

function provider(): Provider {
  const f = fetch as unknown as Parameters<typeof retell>[2]
  switch (env('AI_PROVIDER')) {
    case 'retell': return retell(env('RETELL_API_KEY'), env('RETELL_AGENT_ID'), f)
    case 'vapi': return vapi(env('VAPI_API_KEY'), env('VAPI_ASSISTANT_ID'), env('VAPI_PHONE_NUMBER_ID'), f)
    default: return noProvider()
  }
}

const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await admin.rpc(fn, args)
  if (error) throw error
  return data as T
}
const callCols = 'id, lead_id, agent_id, attempt, status, provider_call_id, control_url, check_id, routed, summary, booked_for'

const store: Store = {
  // P976: the voice split (migration 271). Agents live in ai_caller_settings.voice_agents (written by retell_split).
  async voiceAgents() {
    const { data } = await admin.from('ai_caller_settings').select('voice_agents').eq('id', true).maybeSingle()
    return (data?.voice_agents as Record<string, { agent_id: string }> | null) ?? null
  },
  async voiceCounts(tests) {
    const { data, error } = await admin.rpc('ai_caller_voice_counts', { p_tests: tests })
    if (error) throw error
    return Object.fromEntries(((data ?? []) as { voice: string; n: number }[]).map(r => [r.voice, Number(r.n)]))
  },
  async leadVoice(leadId, callId) {
    const { data } = await admin.from('ai_calls').select('voice').eq('lead_id', leadId).neq('id', callId).not('voice', 'is', null).order('created_at', { ascending: false }).limit(1).maybeSingle()
    return data?.voice ?? null
  },
  async setVoice(callId, voice) {
    const { error } = await admin.from('ai_calls').update({ voice }).eq('id', callId)
    if (error) console.error('ai-caller setVoice', callId, error.message)
  },
  async live() {
    const [{ data: rc }, { data: s }] = await Promise.all([
      admin.from('recovery_config').select('ai_caller_live').limit(1).maybeSingle(),
      admin.from('ai_caller_settings').select('max_call_secs').eq('id', true).maybeSingle(),
    ])
    return { on: !!rc?.ai_caller_live, maxSecs: s?.max_call_secs ?? 300 }
  },
  async call(id) { const { data } = await admin.from('ai_calls').select(callCols).eq('id', id).maybeSingle(); return data },
  async callByProvider(pid) { if (!pid) return null; const { data } = await admin.from('ai_calls').select(callCols).eq('provider_call_id', pid).maybeSingle(); return data },
  async lead(id) {
    const { data: l } = await admin.from('leads').select('id, contact_name, phone, state, qualifier_answers, inbound_product, is_sample, reactivation_id, coverage_type').eq('id', id).maybeSingle()
    if (!l) return null
    const qa = (l.qualifier_answers ?? {}) as Record<string, unknown>
    // P926: only a sample lead can carry a test (admin test calls); a real lead never does.
    const test = l.is_sample && qa.test && typeof qa.test === 'object' ? qa.test as { check?: 'yes' | 'no' | 'none'; transferTo?: string; voice?: string | null } : null
    // P952: a reactivation person: their own opener, and a voicemail only the first time.
    const rc = l.reactivation_id ? (await admin.from('reactivation_contacts').select('voicemail_left').eq('id', l.reactivation_id).maybeSingle()).data : null
    // P1016: the lead type in the caller's words (the lead's type, else its agent's, else "life insurance").
    const product = (await admin.rpc('coverage_words_for_lead', { p_lead: l.id }).then(r => r.data, () => null)) as string | null
    return { product, id: l.id, first: String(l.contact_name ?? '').split(' ')[0] || 'there', phone: l.phone, state: l.state, tz: (qa.tz as string) ?? null,
      need: (l.inbound_product as string) ?? 'Mortgage protection', age: (qa.age_band as string) ?? null, test,
      reactivation: l.reactivation_id ? { voicemailLeft: !!rc?.voicemail_left } : null,
      homeowner: typeof qa.homeowner === 'boolean' ? qa.homeowner : null, mortgage: (qa.mortgage_balance_band as string) ?? null }
  },
  async agent(id) {
    const [{ data: p }, { data: lp }, reach, live] = await Promise.all([
      admin.from('profiles').select('id, full_name, phone, timezone').eq('id', id).maybeSingle(),
      admin.from('agent_lead_product').select('mode, live_hours, tz').eq('agent_id', id).maybeSingle(),
      admin.rpc('transfer_reach_for', { p_agent: id }),
      admin.rpc('agent_live_now', { p_agent: id }),
    ])
    if (!p) return null
    const r = Array.isArray(reach.data) ? reach.data[0] : reach.data
    // P1126 (Brayden, Dec 3): live transfers follow the agent's "Taking live transfers" switch (agent_live_now, migration
    // 303), not working hours. On = transfer any time (the switch is the hours); off = book. Working hours only decide
    // when appointments can be booked. If the check fails, fall back to the old hours.
    const on = live.error ? null : live.data === true
    return { id: p.id, first: String(p.full_name ?? '').split(' ')[0], phone: p.phone,
      mode: on == null ? (lp?.mode ?? 'appts') : on ? 'both' : 'appts', hours: on ? ALL_DAY : (lp?.live_hours ?? {}),
      tz: lp?.tz ?? p.timezone ?? 'America/Chicago', reachable: r?.ready !== false }
  },
  async takes(leadId) { const r = await rpc<{ by: 'ai' | 'wait' | 'blocked' | 'none'; reason: string | null; state: string | null }[]>('ai_caller_takes', { p_lead: leadId }); return r[0] ?? { by: 'wait', reason: 'rules', state: 'wait_retry' } },
  async notDialed(callId, reason) { await rpc('ai_caller_not_dialed', { p_call: callId, p_reason: reason }) },
  async status(callId, status, patch = {}) { return rpc('ai_caller_status', { p_call: callId, p_status: status, p_patch: patch }) },
  async result(callId, outcome, patch = {}) { return rpc('ai_caller_result', { p_call: callId, p_outcome: outcome, p_patch: patch }) },
  async slots(callId) { return rpc<string[]>('ai_caller_slots', { p_call: callId, p_limit: 6 }) },
  async book(callId, at) { return rpc('ai_caller_book', { p_call: callId, p_at: at }) },
  async insertCheck(row) {
    const { data, error } = await admin.from('transfer_checks').insert({ ...row, status: 'sent' }).select('id, status, answer, expires_at, seen_token, summary, is_test, ai_call_id').maybeSingle()
    if (error) return null // 23505: the agent is being checked by a VA right now
    return data
  },
  async check(id) { const { data } = await admin.from('transfer_checks').select('id, status, answer, expires_at, summary, ai_call_id').eq('id', id).maybeSingle(); return data },
  async sendCheck(c: CheckRow & { seen_token?: string; summary?: Record<string, unknown> }, agentId) {
    const { data: devices } = await admin.from('push_devices').select('token, platform, permission').eq('profile_id', agentId)
    const seenUrl = `${env('SUPABASE_URL')}/functions/v1/transfer-voice?${new URLSearchParams({ event: 'seen', check: c.id, t: c.seen_token ?? '' })}`
    const out = devices?.length ? await sendAll(senders, devices, checkPush({ id: c.id, summary: c.summary ?? {}, ai_call_id: (c as { ai_call_id?: string }).ai_call_id ?? 'ai' /* every check sent here is the AI's */ }, seenUrl)) : { reached: 0, dead: [], errors: ['no_device'] }
    const okSent = out.reached > 0
    await admin.from('transfer_checks').update(okSent
      ? { sent_at: new Date().toISOString(), expires_at: new Date(Date.now() + 30_000).toISOString(), devices: out.reached }
      : { status: 'failed', fail_reason: out.errors.join('; ').slice(0, 300) || 'no_device' }).eq('id', c.id)
    return okSent
  },
  async markCheck(id, patch, whenStatus) {
    let q = admin.from('transfer_checks').update(patch).eq('id', id)
    if (whenStatus?.length) q = q.in('status', whenStatus)
    const { error } = await q
    if (error) console.error('ai-caller markCheck', id, error.message)
  },
  // P940: minutes, cost and summary for a call whose result was set mid-call (only fills what is still empty).
  async endStats(id, p) {
    const row = Object.fromEntries(Object.entries({ duration_secs: p.duration_secs, cost_cents: p.cost_cents, summary: typeof p.summary === 'string' ? p.summary.slice(0, 1200) : undefined,
      transcript_ref: p.transcript_ref }).filter(([, v]) => v != null))
    const { error } = await admin.from('ai_calls').update(row).eq('id', id).eq('status', 'done').is('duration_secs', null)
    if (error) console.error('ai-caller endStats', id, error.message)
  },
  // P1122: callbacks to the AI's number. The newest lead with that phone that has an agent (E.164 or 10 digits).
  async inboundLead(phone) {
    const d10 = phone.replace(/\D/g, '').slice(-10)
    const { data } = await admin.from('leads').select('id, assigned_rep_id').in('phone', [phone, d10, `1${d10}`]).not('assigned_rep_id', 'is', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    return data ? { lead_id: data.id, agent_id: data.assigned_rep_id } : null
  },
  async inboundCall(leadId, agentId, providerCallId) {
    const { data: was } = await admin.from('ai_calls').select('id').eq('provider', 'retell').eq('provider_call_id', providerCallId).maybeSingle()
    if (was) return was.id
    const { data: last } = await admin.from('ai_calls').select('attempt').eq('lead_id', leadId).order('attempt', { ascending: false }).limit(1).maybeSingle()
    const attempt = (last?.attempt ?? 0) + 1
    if (attempt > 30) return null
    const now = new Date().toISOString()
    const { data, error } = await admin.from('ai_calls').insert({ lead_id: leadId, agent_id: agentId, attempt, status: 'talking', purpose: 'inbound', provider: 'retell',
      provider_call_id: providerCallId, lead_in_at: now, due_at: now, answered_at: now }).select('id').single()
    if (error) { console.error('ai-caller inboundCall', leadId, error.message); return null }
    return data.id
  },
  async inboundUnknown(phone, providerCallId) {
    const { error } = await admin.rpc('route_notify_admins', { p_type: 'ai_inbound_unknown', p_title: 'Someone called the AI number',
      p_detail: `${phone} called (469) 896-8416 and isn't a lead we know. The AI took their name and said a specialist will call back.`,
      p_link: '/admin/settings', p_dedupe: `ai_inbound:${providerCallId}` })
    if (error) console.error('ai-caller inboundUnknown', error.message)
  },
  // P916: the agent's Kinward number (Retell dials from_number; Vapi needs that number's id on Vapi).
  async deedstoneFrom(agentId, callId) {
    const { data, error } = await admin.rpc('deedstone_from', { p_agent: agentId, p_kind: 'ai_call', p_ref: callId })
    if (error || !data) return null
    if (!data.phone) return data.pool === 'reactivation' ? { phone: '', providerId: null, pool: 'reactivation' } : null
    return { phone: data.phone, providerId: data.provider_number_id ?? null, pool: data.pool ?? 'main' }
  },
  // P957: a reactivation transfer's connected seconds (under 30 s is free) and the yes/no to booking texts.
  async transferSecs(id, secs) {
    const { error } = await admin.rpc('reactivation_transfer_secs', { p_call: id, p_secs: Math.max(0, Math.round(secs)) })
    if (error && !/no_delivery/.test(error.message)) console.error('ai-caller transferSecs', id, error.message)
  },
  async textOk(id, yes) { return rpc('reactivation_text_consent', { p_call: id, p_yes: yes }) },
  async clearCheck(c, agentId, why) {
    if (!agentId) return
    try {
      const { data: devices } = await admin.from('push_devices').select('token, platform, permission').eq('profile_id', agentId)
      if (devices?.length) await sendAll(senders, devices, clearPush({ id: c.id, summary: c.summary ?? {} }, why))
    } catch (e) { console.error('ai-caller clearCheck', c.id, (e as Error).message) }
  },
}

// ── P926: Retell setup and admin test calls (cron secret only; CC runs them through fulfillment_cron_post) ──────
const E164 = /^\+1[2-9]\d{9}$/
const SCENARIOS: Record<string, 'yes' | 'no' | 'none' | null> = { booked: null, transfer: 'yes', agent_no: 'no', not_now: null, no_answer: null }
// Whose sample lead a test call is: the made-up team's leader, whoever that is. Never a real agent.
async function testLead(): Promise<{ id: string }> {
  const { data: t } = await admin.from('agent_teams').select('leader_id').eq('is_test', true).eq('active', true).limit(1).maybeSingle()
  if (!t?.leader_id) throw Object.assign(new Error('no test team'), { status: 400 })
  return { id: t.leader_id }
}
async function retellAction(action: string, body: any, d: { store: Store; provider: Provider; env: any }) {
  const f = fetch as unknown as Parameters<typeof retell>[2]
  const key = env('RETELL_API_KEY')
  const hook = `${env('SUPABASE_URL')}/functions/v1/ai-caller?k=${encodeURIComponent(env('AI_WEBHOOK_SECRET'))}`
  switch (action) {
    case 'retell_status': return { key: !!key, agent: !!env('RETELL_AGENT_ID'), llm: !!env('RETELL_LLM_ID'), webhook_secret: !!env('AI_WEBHOOK_SECRET'), provider: env('AI_PROVIDER') || 'none', from: !!env('AI_FROM_NUMBER'), ready: d.provider.ready }
    case 'retell_voices': return { voices: await retellVoices(f, key, !!body?.all) }
    case 'retell_setup': {
      if (!env('AI_WEBHOOK_SECRET')) throw Object.assign(new Error('AI_WEBHOOK_SECRET not set'), { status: 400 })
      const { data: s } = await admin.from('ai_caller_settings').select('max_call_secs').eq('id', true).maybeSingle()
      return retellSetup(f, key, hook, { prompt: String(body?.prompt || retellPrompt()) /* P940: our prompt from retellSpec.js when none is sent */, voice_id: String(body?.voice_id ?? ''), voice: body?.voice ?? {}, max_secs: s?.max_call_secs ?? 300,
        llm_id: env('RETELL_LLM_ID') || null, agent_id: env('RETELL_AGENT_ID') || null })
    }
    case 'retell_split': {
      // P976: add Hope and Mark (ElevenLabs library) to Retell if needed, then create/update one agent per voice on the
      // shared LLM, and save their ids. Run again after any agent-setting change so both agents stay identical.
      if (!env('AI_WEBHOOK_SECRET')) throw Object.assign(new Error('AI_WEBHOOK_SECRET not set'), { status: 400 })
      const { data: s } = await admin.from('ai_caller_settings').select('max_call_secs, voice_agents').eq('id', true).maybeSingle()
      const agents = await retellSplit(f, key, hook, { llmId: env('RETELL_LLM_ID'), maxSecs: s?.max_call_secs ?? 300, saved: s?.voice_agents ?? null })
      const { error } = await admin.from('ai_caller_settings').update({ voice_agents: agents, updated_at: new Date().toISOString() }).eq('id', true)
      if (error) throw error
      return { agents, check: await retellSplitCheck(f, key, agents, env('RETELL_LLM_ID')) }
    }
    case 'retell_split_check': {
      const { data: s } = await admin.from('ai_caller_settings').select('voice_agents').eq('id', true).maybeSingle()
      return { agents: s?.voice_agents ?? null, check: await retellSplitCheck(f, key, s?.voice_agents ?? null, env('RETELL_LLM_ID')) }
    }
    case 'retell_number': {
      if (!env('RETELL_AGENT_ID')) throw Object.assign(new Error('set up the agent first'), { status: 400 })
      return retellNumber(f, key, env('RETELL_AGENT_ID'), Number(body?.area_code) || 512)
    }
    case 'retell_numbers': return { numbers: await retellNumbers(f, key) }
    // P1122: Twilio Elastic SIP trunk → Retell (twilioSip.ts). phone = the Twilio number, +1XXXXXXXXXX.
    case 'retell_inbound': {
      // P1122: answer callbacks on an imported number: inbound webhook = ours (lead lookup), fallback agent = the main one.
      const phone = String(body?.phone ?? '')
      if (!E164.test(phone)) throw Object.assign(new Error('phone must be +1XXXXXXXXXX'), { status: 400 })
      return retellInbound(f, key, { phone, agentId: env('RETELL_AGENT_ID'), webhookUrl: hook })
    }
    case 'sip_status': case 'sip_debug': case 'sip_geo': case 'sip_setup': case 'sip_attach': case 'retell_import': case 'retell_delete_number': {
      const phone = String(body?.phone ?? '')
      if (!E164.test(phone)) throw Object.assign(new Error('phone must be +1XXXXXXXXXX'), { status: 400 })
      const sets = credSets(env)
      if (action === 'sip_status') return sipStatus(f, sets, phone)
      if (action === 'sip_debug') return sipDebug(f, sets, phone)
      if (action === 'sip_geo') return sipGeo(f, sets, phone, body?.enable === true)
      if (action === 'sip_setup') return sipSetup(f, sets, phone)
      if (action === 'sip_attach') return sipAttach(f, sets, phone)
      if (action === 'retell_delete_number') return retellDeleteNumber(f, key, phone)
      if (!env('RETELL_AGENT_ID')) throw Object.assign(new Error('set up the agent first'), { status: 400 })
      return retellImport(f, key, { phone, terminationUri: SIP.termination, agentId: env('RETELL_AGENT_ID'), nickname: 'Kinward AI caller (Twilio)' })
    }
    case 'retell_call': return retellCall(f, key, String(body?.provider_call_id ?? ''))
    case 'test_call': {
      // Dials ONLY the number given here, as a sample lead of the made-up team's leader. ai_caller_live is not read or changed.
      const to = String(body?.to ?? ''), scenario = String(body?.scenario ?? '')
      if (!E164.test(to)) throw Object.assign(new Error('to must be +1XXXXXXXXXX'), { status: 400 })
      if (!(scenario in SCENARIOS)) throw Object.assign(new Error(`scenario: ${Object.keys(SCENARIOS).join(' | ')}`), { status: 400 })
      const transferTo = body?.transfer_to ? String(body.transfer_to) : null
      if (transferTo && !E164.test(transferTo)) throw Object.assign(new Error('transfer_to must be +1XXXXXXXXXX'), { status: 400 })
      const ag = await testLead()
      // The same answers the Kinward form (submit-mp-lead) collects, so the AI confirms them (P940).
      // P976: voice hope | mark picks the voice; none = the next in the split.
      const voice = ['hope', 'mark'].includes(String(body?.voice)) ? String(body.voice) : null
      const qa = { tz: 'America/Chicago', age_band: '45-54', homeowner: true, mortgage_balance_band: '200-300k', smoker: false, test: { check: SCENARIOS[scenario], transferTo, scenario, voice } }
      // No phone on insert, so the new-lead router never queues it for a VA; the phone goes on right after.
      const { data: lead, error: le } = await admin.from('leads').insert({ business_name: 'P926 test call', contact_name: `Brayden (test ${scenario.replace('_', ' ')})`,
        lead_type: 'mortgage_protection', is_sample: true, assigned_rep_id: ag.id, state: 'TX', qualifier_answers: qa }).select('id').single()
      if (le) throw le
      const { error: pe } = await admin.from('leads').update({ phone: to }).eq('id', lead.id)
      if (pe) throw pe
      const { data: call, error: ce } = await admin.from('ai_calls').insert({ lead_id: lead.id, agent_id: ag.id, attempt: 1, lead_in_at: new Date().toISOString(), provider: 'retell' }).select('id').single()
      if (ce) throw ce
      // P1122: from = dial from this number instead of AI_FROM_NUMBER (to test an imported Twilio number before the switch).
      const from = body?.from && E164.test(String(body.from)) ? String(body.from) : null
      const dd = from ? { ...d, env: { ...d.env, from } } : d
      return { lead_id: lead.id, call_id: call.id, from: dd.env.from, start: await handle('start', { call_id: call.id }, dd) }
    }
    case 'retell_chat': {
      // P940: Retell's own chat (no phone): the live LLM and prompt with our real functions, on a sample lead of the
      // made-up team's leader. The transcript goes on that test call's row (pg_net stops reading replies after 5 s).
      const scenario = String(body?.scenario ?? ''), turns = (Array.isArray(body?.turns) ? body.turns : []).map(String).slice(0, 16)
      if (!(scenario in SCENARIOS)) throw Object.assign(new Error(`scenario: ${Object.keys(SCENARIOS).join(' | ')}`), { status: 400 })
      if (!env('RETELL_LLM_ID')) throw Object.assign(new Error('RETELL_LLM_ID not set'), { status: 400 })
      const ag = await testLead()
      const transferTo = body?.transfer_to && E164.test(String(body.transfer_to)) ? String(body.transfer_to) : null
      const qa = { tz: 'America/Chicago', age_band: '45-54', homeowner: true, mortgage_balance_band: '200-300k', smoker: false, test: { check: SCENARIOS[scenario], transferTo, scenario, chat: true } }
      const { data: lead, error: le } = await admin.from('leads').insert({ business_name: 'P926 test call', contact_name: `Brayden (chat ${scenario.replace('_', ' ')})`,
        lead_type: 'mortgage_protection', is_sample: true, assigned_rep_id: ag.id, state: 'TX', qualifier_answers: qa }).select('id').single()
      if (le) throw le
      await admin.from('leads').update({ phone: '+15555550100' }).eq('id', lead.id) // fictional 555 number: nothing is dialed
      const { data: row, error: ce } = await admin.from('ai_calls').insert({ lead_id: lead.id, agent_id: ag.id, attempt: 1, lead_in_at: new Date().toISOString(), provider: 'retell' }).select('id').single()
      if (ce) throw ce
      let vars: Record<string, unknown> = {}
      const fake = { ...d.provider, ready: true, start: async (a: { vars: Record<string, unknown> }) => { vars = a.vars; return { providerCallId: `chat-${row.id}` } } }
      const st = await handle('start', { call_id: row.id }, { ...d, provider: fake as Provider })
      // The chat runs on after we reply (pg_net hangs up at 5 s); the log is written after every turn.
      const run = retellChat(f, key, { llmId: env('RETELL_LLM_ID'), chatAgentId: body?.chat_agent_id ? String(body.chat_agent_id) : null, vars, metadata: { call_id: row.id }, turns,
        onChat: async (chatId: string) => { await admin.from('ai_calls').update({ provider_call_id: chatId, status: 'talking' }).eq('id', row.id) },
        onTurn: async (log: string[]) => { await admin.from('ai_calls').update({ transcript_ref: log.join('\n').slice(0, 20000) }).eq('id', row.id) } })
        .catch(async e => { await admin.from('ai_calls').update({ transcript_ref: `chat failed: ${String((e as Error).message).slice(0, 500)}` }).eq('id', row.id) })
      const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
      if (rt) rt.waitUntil(run); else await run
      return { call_id: row.id, start: st }
    }
    case 'test_cleanup': {
      // The test leads keep their calls (admin AI calls shows them) but lose the phone numbers.
      const { data, error } = await admin.from('leads').update({ phone: null, qualifier_answers: { cleaned: true } }).eq('business_name', 'P926 test call').eq('is_sample', true).select('id')
      if (error) throw error
      return { cleaned: data?.length ?? 0 }
    }
    default: return null
  }
}

const cors = { 'Content-Type': 'application/json' }
Deno.serve(async req => {
  const url = new URL(req.url)
  try {
    const body = await req.json().catch(() => ({}))
    const d = { store, provider: provider(), env: { now: () => Date.now(), from: env('AI_FROM_NUMBER') || null, words: WORDS, pauseMs: 2500 } }
    if (url.searchParams.get('k')) {
      // The provider's webhook and tool calls.
      if (!env('AI_WEBHOOK_SECRET') || url.searchParams.get('k') !== env('AI_WEBHOOK_SECRET')) return new Response('forbidden', { status: 403 })
      // P1122: Retell's inbound webhook (a lead calling the AI's number back) comes to the same URL.
      if (body?.event === 'call_inbound') {
        const ci = body.call_inbound ?? {}
        return new Response(JSON.stringify(await inbound(store, d.env, { providerCallId: String(ci.call_id ?? ''), from: String(ci.from_number ?? ''), to: String(ci.to_number ?? '') })), { headers: cors })
      }
      return new Response(JSON.stringify(await handle('event', body, d)), { headers: cors })
    }
    if (!(await isCron(req, admin))) return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: cors })
    const setup = await retellAction(String(body?.action ?? ''), body, d)
    if (setup) return new Response(JSON.stringify(setup), { headers: cors })
    return new Response(JSON.stringify(await handle(String(body?.action ?? ''), body, d)), { headers: cors })
  } catch (e) {
    const err = e as Error & { status?: number }
    console.error('ai-caller', err.message)
    return new Response(JSON.stringify({ error: err.message }), { status: err.status ?? 500, headers: cors })
  }
})
