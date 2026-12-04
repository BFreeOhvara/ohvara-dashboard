// P1119 — the agent's "Your fresh leads" card as plain logic (no React, no network but the `db` handed in). Agents
// never see the words of the engine behind it: only leads, booked, live transfers, lead spend and cost per lead.
// my_lead_results() (migration 301) returns { d7: {...}, d30: {...} }; spent_cents is what they were billed for
// delivered spend in that window.
export const RESULT_SPANS = [{ key: 'd7', label: '7 days' }, { key: 'd30', label: '30 days' }]

export const resultsApi = db => ({
  mine: async () => {
    const { data, error } = await db.rpc('my_lead_results')
    if (error) throw new Error(error.message || 'Something went wrong. Try again.')
    return data
  },
})

const dollars = c => `$${(Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// The five numbers for one window: [{ key, label, value, money }].
export function resultRows(r) {
  const leads = Number(r?.leads || 0)
  const spent = Number(r?.spent_cents || 0)
  return [
    { key: 'leads', label: 'Leads', value: String(leads) },
    { key: 'booked', label: 'Booked', value: String(Number(r?.booked || 0)) },
    { key: 'transfers', label: 'Live transfers', value: String(Number(r?.transfers || 0)) },
    { key: 'spent', label: 'Lead spend', value: dollars(spent), money: true },
    { key: 'cpl', label: 'Cost per lead', value: leads > 0 ? dollars(Math.round(spent / leads)) : 'None yet', money: leads > 0 },
  ]
}
