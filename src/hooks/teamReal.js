// P1120 — the Team tier's calls on the real database (lib/team1120.js teamApi bound to this app's client). Kept out of
// src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'
import { teamApi } from '../lib/team1120'

export const TEAM = teamApi(supabase)
