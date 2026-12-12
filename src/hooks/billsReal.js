// P1157 — the agent's two bills on the real database: my_bills() (320_p1157_weekly_one_bill.sql).
//   weekly:  the Dialer + Text campaign (price, this week's hours and texts, the extra so far, next charge day) or null
//   monthly: { items: [{ key, label, cents, ending }], total_cents, next, bill_day }  one bill, one date
// Kept out of src/template, which holds sample-only code (templateScan.test.js).
import { supabase } from '../lib/supabase'

export async function loadMyBills() {
  const { data, error } = await supabase.rpc('my_bills')
  return error ? null : data
}
