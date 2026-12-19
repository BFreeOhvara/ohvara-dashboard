// help-voice — Roadmap Goal 9, Twilio's webhook for the tracking number: a
// caller waits in a conference while the VAs' browser phones ring, and the
// first VA to answer joins. The logic is core.ts; this file wires Deno.
//
// Deploy WITHOUT jwt verification (Twilio calls it; core.ts checks the
// X-Twilio-Signature on every request):
//   npx.cmd supabase functions deploy help-voice --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
// Secrets: CALLER_ID_TWILIO_AUTH_TOKEN (signs Twilio's requests),
// CALLER_ID_TWILIO_ACCOUNT_SID (rings the VAs), HELP_TRACKING_NUMBER (the
// tracking number, read-only: the VA legs' From).
// The tracking number's Voice URL = https://jjextitmbptoaolacocs.supabase.co/functions/v1/help-voice
// P916: every Kinward number's Voice URL is the same address (Settings → Kinward numbers says so).
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, type Store, type RouteStore } from './core.ts'
import type { BridgeStore } from './deedstone.ts'
import { twilioClient } from '../_shared/twilio.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const calls = () => admin.from('help_calls')
const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN') ?? null

const store: Store = {
  async voiceLive() {
    const { data } = await admin.from('recovery_config').select('voice_live').limit(1).maybeSingle()
    return !!data?.voice_live
  },
  async activeVas() {
    const { data, error } = await admin.from('profiles').select('id')
      .eq('role', 'fulfillment').eq('is_active', true).or('is_demo.is.null,is_demo.eq.false')
    if (error) throw error
    return (data ?? []).map(p => p.id)
  },
  async insertHelpCall(row) {
    const { data, error } = await calls().upsert(row, { onConflict: 'call_sid', ignoreDuplicates: true }).select('call_sid')
    if (error) throw error
    return (data ?? []).length > 0
  },
  async helpCall(callSid) {
    const { data } = await calls().select('*').eq('call_sid', callSid).maybeSingle()
    return data
  },
  async claimHelpCall(callSid, vaId, vaCallSid) {
    const { data, error } = await calls()
      .update({ status: 'live', va_id: vaId, va_call_sid: vaCallSid, answered_at: new Date().toISOString() })
      .eq('call_sid', callSid).eq('status', 'ringing').select('*').maybeSingle()
    if (error) throw error
    return data
  },
  async updateHelpCall(callSid, patch, whenStatus) {
    let q = calls().update(patch).eq('call_sid', callSid)
    if (whenStatus) q = q.in('status', whenStatus)
    const { data, error } = await q.select('*').maybeSingle()
    if (error) throw error
    return data
  },
  async setLeadTransferStatus(leadId, status) {
    const { error } = await admin.from('leads').update({ transfer_status: status }).eq('id', leadId)
    if (error) throw error
  },
  async logMissedTransfer(callSid) {
    const { error } = await admin.rpc('log_missed_transfer', { p_call_sid: callSid })
    if (error) throw error
  },
}

// P882 — routing: one VA at a time through call_queue (SQL), after-hours greeting, rescue, the sweep's timeout.
const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await admin.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}
const route: RouteStore = {
  deskOpen: async () => !!(await rpc('route_desk_open', {})),
  async afterHoursText() {
    const { data } = await admin.from('recovery_config').select('after_hours_text').limit(1).maybeSingle()
    return data?.after_hours_text ?? null
  },
  routeInbound: async (callSid, caller, to) => (await rpc('route_inbound', { p_call_sid: callSid, p_caller: caller, p_to: to ?? null })) ?? { queue_id: null },
  afterHoursCall: async (callSid, caller) => { await rpc('route_after_hours_call', { p_call_sid: callSid, p_caller: caller }) },
  inboundGone: async callSid => { await rpc('route_inbound_gone', { p_call_sid: callSid }) },
  async vaLeftLine(callSid, vaLegSid) {
    const { data } = await admin.from('va_lines').select('id').eq('help_call_sid', callSid).neq('status', 'ended')
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    return data?.id ? !!(await rpc('line_va_left', { p_line: data.id, p_call_sid: vaLegSid })) : false
  },
  async isCron(secret) {
    const { data } = await admin.rpc('fulfillment_cron_ok', { p_secret: secret })
    return data === true
  },
  // P916: a call to a Kinward number rings the caller's own agent first.
  deedstone: {
    inboundStart: async (callSid, caller, to) => (await rpc('deedstone_inbound_start', { p_call_sid: callSid, p_caller: caller, p_to: to }))
      ?? { agent: false, phone: null, name: null },
    async inboundName(callSid) {
      const { data } = await admin.from('deedstone_inbound').select('name').eq('call_sid', callSid).maybeSingle()
      return data?.name ?? null
    },
    inboundTook: async callSid => { await rpc('deedstone_inbound_took', { p_call_sid: callSid }) },
    inboundDone: async callSid => !!(await rpc('deedstone_inbound_done', { p_call_sid: callSid })),
  },
  // P932: the hold line and the AI front desk (migration 262).
  team: {
    throughTake: async (from, to, callSid) => (await rpc('team_through_take', { p_from: from, p_to: to, p_call_sid: callSid })) ?? {},
    inboundStart: async (callSid, from, to) => (await rpc('team_inbound_start', { p_call_sid: callSid, p_caller: from, p_to: to })) ?? {},
    async call(id) {
      const { data } = await admin.from('deedstone_calls')
        .select('id, status, client_name, conference, agent_call_sid, inbound_sid, client_phone, from_number, agent_phone, direction')
        .eq('id', id).maybeSingle()
      return data
    },
    async save(id, patch, whenOpen) {
      let q = admin.from('deedstone_calls').update(patch).eq('id', id)
      if (whenOpen) q = q.neq('status', 'ended')
      const { error } = await q
      if (error) console.error('deedstone_calls team', id, error.message)
    },
    voicemailSaved: async (id, sid, secs) => { await rpc('team_voicemail_saved', { p_call: id, p_recording_sid: sid, p_secs: secs }) },
    async notice() {
      const { data } = await admin.from('agent_team_settings').select('monitor_notice').limit(1).maybeSingle()
      return data?.monitor_notice || 'This call may be monitored for quality.'
    },
  },
  // P1130: the Dialer's call-through (dialer_through_take, migration 307). Not applied yet → never matches.
  dialer: {
    async through(from, to, callSid) {
      const { data, error } = await admin.rpc('dialer_through_take', { p_from: from, p_to: to, p_call_sid: callSid })
      return error ? null : data
    },
    url: sessionId => `${SUPABASE_URL}/functions/v1/dialer-voice?step=agent&s=${sessionId}`,
  },
  frontDesk: {
    start: async callSid => (await rpc('front_desk_start', { p_call_sid: callSid })) ?? null,
    state: async callSid => (await rpc('front_desk_state', { p_call_sid: callSid })) ?? null,
    async save(callSid, patch) {
      const { error } = await admin.rpc('front_desk_save', { p_call_sid: callSid, p: patch })
      if (error) console.error('front_desk_save', callSid, error.message)
    },
    callback: async (callSid, reason) => (await rpc('front_desk_callback', { p_call_sid: callSid, p_reason: reason })) ?? { ok: false },
    path: async (carrier, need) => (carrier ? await rpc('servicing_path', { p_carrier: carrier, p_kind: need }) : null),
    async settings() {
      const { data } = await admin.from('hold_line_settings').select('*').eq('id', 1).maybeSingle()
      return data
    },
  },
}

// P916: an agent's Call through Kinward (fulfillment-call agent_call rang their phone; this answers it).
// P1190: every Call button; the lead joins a conference, and deedstone_call_finish closes the row (auto No answer).
const bridge: BridgeStore = {
  async bridgeCall(id) {
    const { data } = await admin.from('deedstone_calls')
      .select('id, status, client_name, ended_at, conference, agent_call_sid, client_call_sid').eq('id', id).maybeSingle()
    return data
  },
  async bridgeFinish(id, reason) {
    const { data, error } = await admin.rpc('deedstone_call_finish', { p_call: id, p_reason: reason })
    if (error) { console.error('deedstone_call_finish', id, error.message); return {} }
    return (data ?? {}) as Record<string, unknown>
  },
  bridgeConnect: async id => (await rpc('deedstone_call_connect', { p_call: id })) ?? { ok: false, reason: 'gone' },
  async bridgeSave(id, patch, whenOpen) {
    let q = admin.from('deedstone_calls').update(patch).eq('id', id)
    if (whenOpen) q = q.neq('status', 'ended')
    const { error } = await q
    if (error) console.error('deedstone_calls', id, error.message)
  },
}

Deno.serve(req => handle(req, store, SID && TOKEN ? twilioClient(SID, TOKEN) : null, {
  authToken: TOKEN,
  publicUrl: `${SUPABASE_URL}/functions/v1/help-voice`,
  trackingNumber: Deno.env.get('HELP_TRACKING_NUMBER') ?? null,
  holdBase: Deno.env.get('HOLD_MUSIC_BASE') ?? null,   // P932: default https://ohvara-dashboard.vercel.app/hold
  // P1120: what a team caller hears while the other side picks up (US ringback, public/hold/ringback.mp3).
  ringbackUrl: `${(Deno.env.get('HOLD_MUSIC_BASE') ?? 'https://ohvara-dashboard.vercel.app/hold').replace(/\/$/, '')}/ringback.mp3`,
}, route, bridge))
