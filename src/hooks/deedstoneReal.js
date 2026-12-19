// P916 — Kinward calling for the agent portal, the real side (same shape as template/deedstone.js SAMPLE_DEEDSTONE).
// fulfillment-call places the calls; the phone and the call rows come from migration 255's functions and RLS.
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { callDeedstone, callBody, e164 } from '../lib/deedstoneCall'

// ─────────────────────────────────────────────────────────────────────────────────────────────────────
const words = { bad_phone: 'Enter a 10-digit US phone number.' }
// Every usePhone on the page (Settings, the Dialer, the gate) refreshes together once a cell is verified.
const subs = new Set()
async function verify(body) {
  const { data, error } = await supabase.functions.invoke('cell-verify', { body })
  if (error) {
    let detail = null
    try { detail = await error.context?.json?.() } catch { /* no body */ }
    const x = new Error(detail?.error || 'Couldn’t send the code. Try again.')
    x.code = detail?.code
    x.tries_left = detail?.tries_left
    throw x
  }
  return data
}

export const REAL_DEEDSTONE = {
  source: 'real',
  usePhone() {
    const [s, setS] = useState({ phone: null, pending: false, pendingPhone: null, must: false, loading: true })
    const refresh = useCallback(async () => {
      const { data, error } = await supabase.rpc('my_deedstone_phone')
      // Not applied yet (migration 255) reads as not connected, never an error on the page (and never gates anyone).
      if (error) { setS({ phone: null, pending: false, pendingPhone: null, must: false, loading: false }); return }
      setS({ phone: data?.phone ?? null, pending: !!data?.pending, pendingPhone: data?.pending_phone ?? null, must: !!data?.must, loading: false })
    }, [])
    useEffect(() => { refresh(); subs.add(refresh); return () => { subs.delete(refresh) } }, [refresh])
    return { ...s, refresh: async () => { await refresh(); subs.forEach(f => f !== refresh && f()) } }
  },
  // P1139: Twilio Verify through cell-verify. Text only (the call backup was taken out, Dec 9).
  async sendCode(phone) {
    const e = e164(phone)
    if (!e) { const err = new Error(words.bad_phone); err.code = 'bad_phone'; throw err }
    return verify({ action: 'send', phone: e })
  },
  // { ok, phone } or { ok: false, reason, tries_left } (CODE_WORDS reads the reason).
  async confirm(code) {
    try { return await verify({ action: 'check', code: String(code) }) } catch (e) {
      if (e.code && e.code !== 'not_configured') return { ok: false, reason: e.code, tries_left: e.tries_left }
      throw e
    }
  },
  async disconnect() {
    const { error } = await supabase.rpc('deedstone_phone_disconnect')
    if (error) throw new Error('Couldn’t disconnect. Try again.')
  },
  call: target => callDeedstone(supabase, 'agent_call', callBody(target)),
  // P1190: the last answered call still owing a result (the pop-up comes back), the pop-up's result, Undo.
  async pending() {
    const { data, error } = await supabase.rpc('my_pending_call')
    return error ? null : data || null
  },
  async outcome(id, k) {
    const { data, error } = await supabase.rpc('my_call_outcome', { p_call: id, p_outcome: k })
    if (error) throw new Error(error.message || 'Not saved')
    return data
  },
  async undo(id) {
    const { data, error } = await supabase.rpc('my_call_undo', { p_call: id })
    if (error) throw new Error(error.message || 'Not undone')
    return data
  },
  hangup: id => callDeedstone(supabase, 'agent_hangup', { call_id: id }),
  useCall(id) {
    const [row, setRow] = useState(null)
    useEffect(() => {
      if (!id) { setRow(null); return undefined }
      let alive = true
      let t = null
      const read = async () => {
        const { data } = await supabase.from('deedstone_calls').select('status, end_reason, lead_id, connected_at, ended_at, talk_secs, outcome, outcome_auto, outcome_flow, texted').eq('id', id).maybeSingle()
        if (!alive) return
        if (data) setRow(data)
        if (data?.status !== 'ended') t = setTimeout(read, 1500)
      }
      read()
      return () => { alive = false; clearTimeout(t) }
    }, [id])
    return row
  },
}
