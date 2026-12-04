// P1119 — Admin › Ads and Admin › Creatives on the real database (lib/metaAds.js metaApi bound to this app's client).
// Kept out of src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'
import { metaApi } from '../lib/metaAds'

export const ADS = metaApi(supabase)
