// P1272 — clients who need an agent: theirs deleted their account while the client was between two policies. The to-do on the admin's
// Overview and phone Home, and the list behind it. Real: admin_clients_alone, admin_give_old_policy (407). Sample: two made-up clients
// once the bell's link (?alone=1) is opened; nothing is saved.
import { useCallback, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useKept } from '../hooks/useKept'
import { useAdmSource } from './data'

const run = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const missing = e => e?.code === 'PGRST202' || e?.code === '42883'   // before the migration: simply nothing to show
const REAL = {
  list: () => run('admin_clients_alone').catch(e => { if (missing(e)) return null; throw e }),
  give: (client, agent) => run('admin_give_old_policy', { p_policy: client, p_agent: agent }),
}

const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
const card = (client, first, last, x) => ({ client, first, last, phone: '5125550142', car: 'Americo', old_car: 'Globe Life', old_num: 'GL448120', state: 'wait', issued: null, paid: null, bad: null, bad_on: null, ours: false, booked: null, couldnt: false, gone: day(2), test: false, team: 'Saint Imperial', team_id: 'tm-si', n: 1, ...x })
const seeds = [card('al-1', 'Clara', 'Cole', { issued: day(4) }), card('al-2', 'Luis', 'Ortega', { state: 'ok', issued: day(9), paid: day(1), old_car: 'Gerber Life', old_num: null, n: 2 })]
const agents = [['ag-dana', 'Dana Walker', 'Saint Imperial', 'tm-si'], ['ag-james', 'James Okafor', 'Saint Imperial', 'tm-si'], ['ag-marcus', 'Marcus Reed', 'Reed Agency', 'tm-reed']].map(([id, name, team, team_id]) => ({ id, name, team, team_id, test: false }))
let asked = false, given = []
const sampleOn = () => (asked ||= new URLSearchParams(globalThis.location?.search || '').get('alone') === '1')
const SAMPLE = {
  list: async () => ({ today: day(0), items: sampleOn() ? seeds.filter(x => !given.includes(x.client)) : [], agents }),
  give: async (client, agent) => { given = agent ? [...given, client] : given.filter(c => c !== client); return SAMPLE.list() },
}

const NONE = []
export function useAlone() {
  const real = useAdmSource() === 'real', api = real ? REAL : SAMPLE
  const { data, error, loading, reload, put } = useKept(real ? 'adm-alone' : `adm-alone-sample-${sampleOn()}`, api.list)
  // It throws the server's own words, and the list is read again: somebody else may have been quicker.
  const give = useCallback(async (client, agent) => { try { put(await api.give(client, agent)) } catch (e) { reload(); throw e } }, [api, put, reload])
  return { items: data?.items || NONE, agents: data?.agents || NONE, error: data ? null : error, loading, reload, give }
}

// The bell's link and the to-do's: /admin?alone=1. Open once there's an answer, read again so it's never an old one.
export function useAloneLink({ loading, reload }) {
  const [params, setParams] = useSearchParams(), wants = params.get('alone') === '1'
  useEffect(() => { if (wants) reload() }, [wants, reload])
  const close = () => { const p = new URLSearchParams(params); p.delete('alone'); setParams(p, { replace: true }) }
  return [wants && !loading, close]
}
