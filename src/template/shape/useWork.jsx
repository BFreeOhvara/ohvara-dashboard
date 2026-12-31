import { useState } from 'react'
import { OutcomePrompt } from '../LeadOutcome'
import { hotLead } from '../hotList1181'
import { Reply } from './Reply'

// Marking how it went, and reading a text reply, from any list. const w = useWork(today); w.mark(row) · w.read(hotRow) · {w.ui}
export function useWork({ rx, na }) {
  const [ask, setAsk] = useState(null), [reply, setReply] = useState(null)
  const pick = (r, k) => { setReply(null); if (k === 'no_answer') na.mark(r.key, r.id, r.name); else setAsk({ lead: hotLead(r.h), start: k, id: r.id }) }
  return {
    mark: (lead, start = null) => setAsk({ lead, start }),
    read: setReply,
    ui: <>
      {reply && <Reply r={reply} rx={rx} onPick={k => pick(reply, k)} onClose={() => setReply(null)} />}
      {ask && <OutcomePrompt lead={ask.lead} start={ask.start} onClose={() => setAsk(null)} onSaved={k => ask.id && rx.resolved?.(ask.id, k)} />}
      {na.toast}
    </>,
  }
}
