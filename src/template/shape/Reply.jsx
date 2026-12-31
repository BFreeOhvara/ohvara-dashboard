import { Drawer } from '../kit'
import { Block } from '../Record'
import { CallOrCopy } from '../CallOrCopy'
import { ResultRibbon } from '../ResultRibbon'
import { HOT_RESULTS, agoText } from '../hotList1181'
import { leadTypeLabel } from '../../lib/reactivation'
import { callOf } from './callOf'

// Somebody who texted back: what they said, call them, how it went.
export function Reply({ r, rx, onPick, onClose }) {
  const h = r.h, facts = [['Phone', r.phone], ['State', [r.city, r.state].filter(Boolean).join(', ')], ['Asked about', h.lead_type && leadTypeLabel(h.lead_type)], ['From your list', h.list_name || h.list]].filter(([, v]) => v), c = callOf({ kind: 'hot', id: r.id, name: r.name, phone: r.phone, hot: r }, rx)
  return (
    <Drawer open center onClose={onClose} title={r.name} sub={`Texted back ${agoText(r.at)}${h.called_at ? '. You called them' : ''}`} footer={<CallOrCopy phone={r.phone} target={c.target} lead={c.lead} onSaved={c.onSaved} onCall={c.onCall} />}>
      <div className="nw-reply" data-sheet="reply">
        <p className="nw-said">“{r.line}”</p>
        <dl className="fx-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <Block title="How did it go?" sub="Pick one after you talk, or after they don’t answer"><ResultRibbon items={HOT_RESULTS.map(([k, l]) => [k, l])} label={`Mark the result for ${r.name}`} onPick={onPick} /></Block>
      </div>
    </Drawer>
  )
}
