// P952/P957 — Reactivate old leads, the real side (same shape as template/reactivation.js SAMPLE_REACTIVATION).
// Functions from migrations 267 + 269. Lists are free; lead-spend reactivation_start checks the card and starts one.
// Each delivered appointment or live call is charged by the database itself (269 reactivation_bill).
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { REACT_ATTEST_VERSION, mergeLeadTypes } from '../lib/reactivation.js'

// Any change (a list made, paid or removed) refreshes every open list view.
const subs = new Set()
const bump = () => subs.forEach(f => f())

const err = (e, fallback) => {
  const x = new Error(e?.message || fallback)
  x.code = e?.hint || e?.code
  return x
}

export const REAL_REACTIVATION = {
  source: 'real',
  useTerms() {
    const [t, setT] = useState({ loading: true })
    useEffect(() => {
      let on = true
      supabase.rpc('reactivation_terms').then(({ data, error }) => {
        if (!on) return
        // Not applied yet (migration 267) reads as "opens soon", never an error on the page.
        setT(error ? { loading: false, unavailable: true, licensed: [] } : { ...data, loading: false, unavailable: false })
      })
      return () => { on = false }
    }, [])
    return t
  },
  useLists() {
    const [s, setS] = useState({ lists: [], loading: true })
    const refresh = useCallback(async () => {
      const { data, error } = await supabase.rpc('my_reactivation_lists')
      setS({ lists: error ? [] : data || [], loading: false })
    }, [])
    useEffect(() => {
      refresh()
      subs.add(refresh)
      const t = setInterval(refresh, 60_000)
      return () => { clearInterval(t); subs.delete(refresh) }
    }, [refresh])
    return { ...s, refresh }
  },
  // P1123: the lead types and whether each one's texts are on (upload_lead_types, migration 300). Not applied yet →
  // our own list with mortgage protection on.
  useLeadTypes() {
    const [t, setT] = useState(() => mergeLeadTypes(null))
    useEffect(() => {
      let on = true
      supabase.from('upload_lead_types').select('key, label, texts_live').order('sort').then(({ data, error }) => {
        if (on && !error) setT(mergeLeadTypes(data))
      })
      return () => { on = false }
    }, [])
    return t
  },
  // P1123: one lead type per list (required by the drawer; the server refuses an unknown one).
  // P1130: into = add to a running campaign of the same type (migration 306); the answer says how many were duplicates.
  async create(name, rows, attest, _existing, leadType = 'mortgage_protection', into = null) {
    const args = { p_name: name, p_rows: rows, p_attest: !!attest, p_attest_version: REACT_ATTEST_VERSION, p_lead_type: leadType }
    const { data, error } = await supabase.rpc('reactivation_create', into ? { ...args, p_into: into } : args)
    if (error) throw err(error, 'Couldn’t check the list. Try again.')
    bump()
    return data
  },
  // P957: lists are free. Start = the card check ($1 hold, released; 3-D Secure when the bank asks), then calling.
  // Returns { status: 'working', card } ('waiting_scrub' only if an outside scrub is switched back on, P1109) or throws { code: prepaid | shared_card | declined | no_card | card_owed … }.
  async start(listId) {
    const call = async pi => {
      const { data, error } = await supabase.functions.invoke('lead-spend', { body: { action: 'reactivation_start', list_id: listId, ...(pi ? { pi } : {}) } })
      if (error) {
        let detail = null
        try { detail = await error.context?.json?.() } catch { /* no body */ }
        const x = new Error(detail?.error || 'Couldn’t check the card. Try again.')
        x.code = detail?.code
        throw x
      }
      return data
    }
    try {
      let r = await call(null)
      if (r?.code === 'needs_action' && r.client_secret) {
        const { invokeBilling, getStripe } = await import('../lib/billing')
        const st = await invokeBilling('status')
        const stripe = await getStripe(st?.publishable_key)
        const { error } = await stripe.handleNextAction({ clientSecret: r.client_secret })
        if (error) { const x = new Error(error.message || 'Your bank didn’t confirm the card.'); x.code = 'declined'; throw x }
        r = await call(r.pi)
      }
      if (r?.ok === false) { const x = new Error(r.error || 'Couldn’t check the card.'); x.code = r.code; throw x }
      return r
    } finally { bump() }
  },
  // P1130 (306): campaigns of one type become one; everyone keeps their place in the texts.
  async merge(into, from) {
    const { data, error } = await supabase.rpc('reactivation_merge', { p_into: into, p_from: from })
    if (error) throw err(error, 'Couldn’t merge them. Try again.')
    bump()
    return data
  },
  // P1130 (307): Texts / Dialer / Both.
  async setMode(listId, mode) {
    const { data, error } = await supabase.rpc('reactivation_set_mode', { p_list: listId, p_mode: mode })
    if (error) throw err(error, 'Couldn’t switch it. Try again.')
    bump()
    return data
  },
  async discard(listId) {
    const { error } = await supabase.rpc('reactivation_discard', { p_list: listId })
    if (error) throw err(error, 'Couldn’t remove the list.')
    bump()
  },
  // P1100 (286): hot leads from the text campaign, only once their charge went through.
  useHotLeads() {
    const [s, setS] = useState({ leads: [], loading: true })
    const refresh = useCallback(async () => {
      const { data, error } = await supabase.rpc('my_hot_leads')
      setS({ leads: error ? [] : data || [], loading: false })
    }, [])
    useEffect(() => {
      refresh()
      hotSubs.add(refresh)
      const t = setInterval(refresh, 30_000)
      return () => { clearInterval(t); hotSubs.delete(refresh) }
    }, [refresh])
    return { ...s, refresh }
  },
  async called(leadId) {
    const { error } = await supabase.rpc('reactivation_hot_called', { p_lead: leadId })
    if (error) throw err(error, 'Couldn’t save that.')
    hotSubs.forEach(f => f())
  },
  // P1126 No answer: off Hot leads, back to the follow-up texts. P1186 (341): it also texts them "Is now a bad time?"
  // (now, or at the next time we may text them) → { next, texted, text_at, first }. A reply wanting to talk makes them hot again.
  async noAnswer(leadId) {
    const { data, error } = await supabase.rpc('reactivation_hot_no_answer', { p_lead: leadId })
    if (error) throw err(error, 'Couldn’t save that.')
    hotSubs.forEach(f => f())
    return data || {}
  },
  // P1186: Undo (5 minutes, before they reply): back in Hot leads; the text is cancelled if it hasn't gone → { text_went }.
  async undoNoAnswer(leadId) {
    const { data, error } = await supabase.rpc('reactivation_hot_no_answer_undo', { p_lead: leadId })
    if (error) throw err(error, 'Couldn’t undo that.')
    hotSubs.forEach(f => f())
    return data || {}
  },
  // Follow up / Not interested / Sold went through set_inbound_outcome; my_hot_leads leaves them out now.
  async resolved() { hotSubs.forEach(f => f()) },
  async unreached(leadId) {
    const { error } = await supabase.rpc('reactivation_hot_unreached', { p_lead: leadId })
    if (error) throw err(error, 'Couldn’t send the text.')
    hotSubs.forEach(f => f())
  },
}
const hotSubs = new Set()
