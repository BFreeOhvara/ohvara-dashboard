import { agentStatusOf } from '../agentView.js'

// P1296 — how many people are on Leads, once: the left menu, the page's own name and "Where they stand" all say this number.
// Somebody our team is still calling, or who's closed out, isn't waiting on anybody. People who texted back aren't leads yet, and are.
export const leadGroups = ({ leads, call }) => {
  const by = { hot: call.filter(r => r.kind === 'hot').length + leads.filter(l => agentStatusOf(l) === 'live').length }
  for (const k of ['booked', 'follow', 'sold', 'no_show', 'not_interested']) by[k] = leads.filter(l => agentStatusOf(l) === k).length
  return by
}
export const leadCount = today => Object.values(leadGroups(today)).reduce((a, b) => a + b, 0)
