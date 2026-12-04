// P1119 — the agent's fresh-lead results (my_lead_results) on the real database, for template/FreshLeads1119.jsx.
// Kept out of src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'
import { resultsApi } from '../lib/leadResults'

export const RESULTS = resultsApi(supabase)
