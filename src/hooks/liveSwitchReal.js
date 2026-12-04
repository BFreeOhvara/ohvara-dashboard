// P1126 — the live-transfer switch on the server (migration 303). template/liveSwitch.js holds the screens' store; the
// real calls live here so src/template stays sample-only.
import { supabase } from '../lib/supabase'

export const LIVE_REAL = {
  load: () => supabase.rpc('my_live_transfers'),
  set: (on, minutes) => supabase.rpc('set_live_transfers', { p_on: on, p_minutes: !on && minutes ? minutes : null }),
}
