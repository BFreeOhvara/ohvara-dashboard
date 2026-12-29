import { supabase } from '../lib/supabase'
import { licensedApi } from '../lib/licensed1278'

// P1278 — the agent portal's side of "Are you licensed?" (Settings › Not licensed yet?). The pages in src/template never talk to supabase themselves.
export const LICENSED = { ...licensedApi(supabase), toRecruit: () => window.location.replace('/recruit') }
