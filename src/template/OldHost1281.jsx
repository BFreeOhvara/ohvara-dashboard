// P1281 — mounted once in each shell: the old policy's card over any page (?oldcall=<row>, from a calendar box or the bell), and the
// question on its own (?oldask=<lead>, Athena's link after a sale she marked).
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { bestOf, EMPTY_OLD, oldSent, oldWrong, titleOf, whenOf } from '../lib/oldCall1281.js'
import { zoneOf } from '../lib/callSlots.js'
import { useAllAgain } from '../hooks/callSheetReal1241'
import { noInternet } from '../lib/deals1282.js'
import { nameOf } from '../lib/oldPolicy1250.js'
import { useSampleLeads } from './data'
import { Drawer, Field, useNote } from './kit'
import { OldAsk } from './OldCall1281'
import { Card } from './OldPolicy1250'
import { useAct, useOldPolicies } from './useOldPolicy1250'
import './submitDeal1282.css'

const sameCall = (a, b) => a.id === b.id || (a.call && b.call && a.call.id === b.call.id)
export function OldHost() {
  const loc = useLocation(), go = useNavigate(), q = new URLSearchParams(loc.search), call = q.get('oldcall'), ask = q.get('oldask')
  const shut = () => { const p = new URLSearchParams(loc.search); p.delete('oldcall'); p.delete('oldask'); const s = p.toString(); go(`${loc.pathname}${s ? `?${s}` : ''}`, { replace: true, state: loc.state }) }
  return <>{call && <OldCallDrawer key={call} id={call} onClose={shut} />}{ask && <OldAskDrawer key={ask} id={ask} onClose={shut} />}</>
}
export function OldCallDrawer({ id, onClose }) {
  const d = useOldPolicies(), [busy, act] = useAct(d), items = d.data?.items || [], x = items.find(i => i.id === id), list = x ? items.filter(i => sameCall(i, x)) : []
  const at = x?.call && whenOf(x.call.at, x.tz, x.mine)
  return (
    <Drawer open onClose={onClose} title={x ? titleOf(x.first) : 'Old policy'} sub={x ? [nameOf(x), at && [at.main, at.sub].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : undefined} footer={<button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button>}>
      <div className="o50-set" data-old-drawer>{list.map(i => <Card key={i.id} x={i} today={d.data.today} busy={busy} act={act} />)}</div>
      {!x && !d.loading && <p className="sd-note" data-old-gone>{d.error ? 'It didn’t load. Close this and try again.' : 'This one isn’t here any more.'}</p>}
    </Drawer>
  )
}
function OldAskDrawer({ id, onClose }) {
  const { data: leads } = useSampleLeads(), l = leads.find(x => x.id === id), d = useOldPolicies(), again = useAllAgain(), note = useNote()
  const [old, setOld] = useState({ ...EMPTY_OLD }), [draft, setDraft] = useState(l?.sale?.draft || ''), [bad, setBad] = useState(null), [busy, setBusy] = useState(false)
  const o = { ...old, best: old.best || bestOf(l) }, phone = l?.rawPhone || l?.phone
  const save = async () => {
    const why = oldWrong(o, { phone, needPhone: false }); if (why) { setBad(why); return }
    if (!o.yes) { note('Got it. Nothing to cancel'); onClose(); return }
    setBusy(true)
    try { const r = await d.api.answer({ lead_id: id, draft: draft || null, old: oldSent(o, { tz: zoneOf(l?.state, l?.city), state: l?.state || null }) }); d.put(r); if (d.real) again(); note(draft ? 'Saved. The call is on your calendar' : 'Saved. Add the first payment date and the call books itself'); onClose() }
    catch (e) { setBad([e.hint || 'all', noInternet(e) ? 'No internet. Nothing was saved.' : e.message]) } finally { setBusy(false) }
  }
  return (
    <Drawer open onClose={onClose} title={l ? `${l.first_name}’s old policy` : 'Their old policy'} footer={<><button type="button" className="tp-primary fx-accent sd-go" disabled={busy || !l} onClick={save} data-old-ask-save>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button></>}>
      <div className="sd" data-old-ask-drawer>
        {!l ? <p className="sd-note">That lead isn’t on your list any more.</p> : <>
          <OldAsk old={o} set={v => { setOld(s => ({ ...s, ...v })); setBad(null) }} who={{ lead_id: id, state: l.state, city: l.city }} draft={draft} bad={bad} name={l.first_name} />
          {o.yes && <Field label="First payment on the new policy"><input type="date" className="tp-input" value={draft} onChange={e => { setDraft(e.target.value); setOld(s => ({ ...s, at: null })) }} data-old-ask-draft /></Field>}
          {bad && <p className="sd-bad" role="alert">{bad[1]}</p>}
        </>}
      </div>
    </Drawer>
  )
}
