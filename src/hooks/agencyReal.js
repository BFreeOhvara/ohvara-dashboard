// P1131 — agency owners' calls on the real database (lib/agency1131.js agencyApi bound to this app's client). Kept out of
// src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'
import { agencyApi } from '../lib/agency1131'

export const AGENCY = agencyApi(supabase)
