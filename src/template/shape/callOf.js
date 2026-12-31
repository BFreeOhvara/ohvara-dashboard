import { targetOf } from '../../lib/deedstoneCall'
import { hotLead } from '../hotList1181'

// A row of today's list (today.js): a lead of theirs, or somebody who texted back.
export const callOf = (r, rx) => (r.kind === 'hot'
  ? { target: { ...targetOf('lead', { id: r.id, name: r.name, phone: r.phone }), hot: true }, lead: hotLead(r.hot.h), onSaved: k => rx.resolved?.(r.id, k), onCall: () => { if (!r.hot.h.called_at) rx.called?.(r.id)?.catch?.(() => {}) } }
  : { target: targetOf('lead', r.lead), lead: r.lead })
