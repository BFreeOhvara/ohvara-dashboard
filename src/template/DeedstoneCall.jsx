import { useCallback, useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff, Undo2, Smartphone } from 'lucide-react'
import { Drawer, useNote } from './kit'
import { useDeedstone, useDataSource, useSampleLeads } from './data'
import { telOf, phoneDigits } from './phoneMask.js'
import { callOutcomeOf, callLen, isShortCall, noAnswerWords, leadForCall } from '../lib/callBridge1190'
import { DeedstoneCallCtx as Ctx, DeedstoneNowCtx, useDeedstoneCall } from './deedstoneCtx'
import { CellVerify } from './DeedstonePhone'
import { OutcomePrompt } from './LeadOutcome'
import { agentStatusOf, FINAL_STATUSES } from './agentView'
import { sampleOnFile } from './deedstone.js'
import { useOptionalAuth } from '../hooks/useAuth'
import { endWords, stepOf, NOT_ON_YET, shown } from '../lib/deedstoneCall'
import './deedstone916.css'
import './team1120.css'

// P916 → P1126 → P1190 (Brayden, Dec 16): "They click Call. It calls the agent and connects them in. We'd know if it
// connected or not, no answer, so they don't even have to mark no answer."
// Every Call button (lead page, All leads, Hot leads, Calendar, Clients, the phone app) is one path: the agent's verified
// cell rings first ("Ohvara call. Press 1 to call Wendy Castillo"), then the lead is dialed from the agent's number and
// joins a conference (a Team Leader can Listen in). This reverses P1126's "no bridge" on purpose. Team agents use this
// same path (their call-through on their own number, P1120, still works when they dial it themselves).
//   Not verified → "Verify your number to call from Ohvara" (the P1176 box), with "Call from my own phone instead".
//   The lead didn't answer / busy → No answer is marked by the system (help-voice → deedstone_call_finish): the sheet
//     says "No answer · texted them" with Undo. The agent didn't press 1 → nothing dialed, nothing marked.
//   Connected → when it ends, "How did the call go?" (the shared result pop-up), which can't be skipped; it comes back
//     on the next page load until answered (my_pending_call).
const TALK_AT = { calling_agent: 0, agent_on: 0, calling_client: 1, live: 2 }

function useNumberOnFile() {
  const profile = useOptionalAuth()?.profile
  const sample = useDataSource() === 'sample'
  const d = phoneDigits(sample ? sampleOnFile() : profile?.phone)
  return d.length === 10 ? d : ''
}

export function DeedstoneCallProvider({ children }) {
  const ds = useDeedstone()
  const note = useNote()
  const { data: leads } = useSampleLeads()
  const onFile = useNumberOnFile()
  // cur: { target, opts, id, err, starting, open, verify, own, hanging }
  const [cur, setCur] = useState(null)
  // ask: the "How did the call go?" pop-up { callId, lead, secs }
  const [ask, setAsk] = useState(null)
  const row = ds.useCall(cur?.id ?? null)
  const me = ds.usePhone()
  const seen = useRef(null)

  const start = useCallback(async (target, opts = {}) => {
    if (!target) return
    setCur({ target, opts, id: null, err: null, starting: true, open: true })
    try {
      const r = await ds.call(target)
      setCur(c => (c && c.target === target ? { ...c, id: r.call_id, starting: false } : c))
    } catch (e) {
      const verify = e.code === 'no_agent_phone'
      setCur(c => (c && c.target === target ? { ...c, starting: false, verify, err: verify ? null : { code: e.code || 'error', message: e.message } } : c))
    }
  }, [ds])

  const close = useCallback(() => setCur(c => (c ? { ...c, open: false } : c)), [])
  const hangup = async () => {
    if (!cur?.id) { close(); return }
    setCur(c => ({ ...c, hanging: true }))
    try { await ds.hangup(cur.id) } catch { note.bad('Couldn’t hang up from here. Hang up on your phone.') }
  }

  // The call ended: a talked call asks how it went; an automatic No answer stays on the sheet with Undo.
  const ended = row?.status === 'ended'
  const kind = ended ? callOutcomeOf(row) : null
  useEffect(() => {
    if (!ended || !cur?.id || seen.current === cur.id) return
    seen.current = cur.id
    const t = cur.target
    if (kind === 'talked' && t.kind === 'lead') {
      const lead = leadForCall(t, leads, cur.opts?.lead)
      if (lead && !FINAL_STATUSES.includes(agentStatusOf(lead))) {
        setCur(c => (c ? { ...c, open: false } : c))
        setAsk({ callId: cur.id, lead, secs: row.talk_secs, onSaved: cur.opts?.onSaved })
      }
    }
  }, [ended, kind, cur, row, leads])

  // An answered call from before (closed the app mid-call, a reload) still owes its result.
  useEffect(() => {
    let alive = true
    ds.pending?.().then(p => {
      if (!alive || !p?.call_id || !p.lead_id) return
      const lead = leadForCall({ kind: 'lead', id: p.lead_id, name: p.name, phone: p.phone }, leads)
      if (lead && !FINAL_STATUSES.includes(agentStatusOf(lead))) setAsk(a => a || { callId: p.call_id, lead, secs: p.talk_secs })
    }).catch(() => {})
    return () => { alive = false }
  }, [ds, leads?.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const saveResult = (callId, k) => ds.outcome?.(callId, k).catch(() => {})
  const noAnswer = async a => {
    try {
      const r = await ds.outcome?.(a.callId, 'no_answer')
      note(noAnswerWords(r, a.lead.first_name))
      a.onSaved?.('no_answer')
    } catch { note.bad('No answer not saved. Try again from the lead.') }
  }
  const undo = async () => {
    try { await ds.undo?.(cur.id); note('Undone. Back as it was'); setCur(c => ({ ...c, undone: true })) } catch (e) { note.bad(e.message || 'Not undone') }
  }

  const t = cur?.target
  const first = t?.name?.split(' ')[0] || 'them'
  let title = ''
  let sub = ''
  let body = null
  let footer = null
  const ownPhone = t?.phone && <a href={telOf(t.phone)} className="ds-own" onClick={close}>Call from my own phone instead</a>
  if (cur?.verify) {
    title = 'Verify your number to call from Ohvara'
    sub = `We ring your cell, you press 1, and we connect ${first}. They see your Kinward number.`
    body = (
      <>
        {!me.loading && <CellVerify me={me} onFile={onFile} autoFocus onDone={() => start(t, cur.opts)} />}
        <p className="ds-hint">{ownPhone}{' '}<small>(not tracked)</small></p>
      </>
    )
    footer = <button type="button" className="tp-btn ov-ghost" onClick={close}>Close</button>
  } else if (cur?.err) {
    const notYet = NOT_ON_YET.includes(cur.err.code)
    title = notYet ? 'Calling from Ohvara isn’t on yet' : 'Can’t call now'
    sub = notYet ? 'Call from your own phone for now.' : cur.err.message?.replace(/^Can't call now: /, '') || 'Try again in a moment.'
    footer = <>{t?.phone && <a href={telOf(t.phone)} className="tp-primary fx-accent ds-tel" onClick={close}><Phone size={16} aria-hidden="true" />Call from my phone</a>}<button type="button" className="tp-btn ov-ghost" onClick={close}>Close</button></>
  } else if (cur && !ended) {
    const st = cur.starting ? { title: 'Calling your phone', sub: 'One moment.' } : stepOf(row?.status || 'calling_agent', t?.name)
    title = st.title
    sub = st.sub
    const at = TALK_AT[row?.status] ?? 0
    body = (
      <ol className="ds-steps" aria-label="Call progress">
        {['Your phone', first, 'Talking'].map((label, i) => <li key={label} className={i < at ? 'is-done' : i === at ? 'is-now' : ''}><i aria-hidden="true">{i + 1}</i>{label}</li>)}
      </ol>
    )
    footer = <>
      <button type="button" className="tp-btn ds-hang" onClick={hangup} disabled={cur.hanging || cur.starting} data-testid="call-hangup"><PhoneOff size={16} aria-hidden="true" />{cur.hanging ? 'Hanging up…' : 'Hang up'}</button>
      <button type="button" className="tp-btn ov-ghost" onClick={close}>Hide</button>
    </>
  } else if (cur && ended) {
    if (kind === 'auto_no_answer' && !cur.undone) {
      title = `No answer · ${first}`
      sub = noAnswerWords(row, first)
      footer = <><button type="button" className="tp-btn ov-ghost" onClick={undo} data-testid="call-undo"><Undo2 size={14} aria-hidden="true" />Undo</button><button type="button" className="tp-primary fx-accent" onClick={close}>Done</button></>
    } else if (kind === 'talked') {
      title = 'Call ended'
      sub = `${t?.kind === 'client' ? '' : `${first} · `}${callLen(row.talk_secs)}`
      footer = <button type="button" className="tp-primary fx-accent" onClick={close}>Done</button>
    } else {
      title = 'Call ended'
      sub = cur.undone ? 'Undone. Nothing marked.' : endWords(row.end_reason, t?.name)
      footer = <button type="button" className="tp-primary fx-accent" onClick={close}>Done</button>
    }
  }
  const hidden = cur && !cur.open && !cur.verify && !cur.err && !ended && (cur.id || cur.starting) ? { name: t?.name || '', talking: row?.status === 'live', show: () => setCur(c => (c ? { ...c, open: true } : c)) } : null
  return (
    <Ctx.Provider value={start}>
      <DeedstoneNowCtx.Provider value={hidden}>{children}</DeedstoneNowCtx.Provider>
      <Drawer open={!!cur?.open} onClose={close} center title={title} sub={sub} footer={footer}>
        <div data-testid="call-sheet" data-call={cur?.verify ? 'verify' : cur?.err ? 'error' : ended ? kind : row?.status || 'starting'}>
          {body}
          {!cur?.verify && !cur?.err && !ended && <p className="ds-brand"><Smartphone size={13} aria-hidden="true" />Answer your phone and press 1. They see <b>{me.phone ? 'your Kinward number' : 'Kinward Protection'}</b>{me.phone ? <> · rings {shown(me.phone)}</> : null}</p>}
        </div>
      </Drawer>
      {ask && (
        <OutcomePrompt key={ask.callId} lead={ask.lead}
          dialer={{ locked: true, sub: `Call · ${callLen(ask.secs)}` }}
          call={{ short: isShortCall(ask.secs), onNoAnswer: () => noAnswer(ask), onSubmitSold: () => saveResult(ask.callId, 'sold') }}
          onSaved={k => { saveResult(ask.callId, k); ask.onSaved?.(k) }}
          onClose={() => setAsk(null)} />
      )}
    </Ctx.Provider>
  )
}

// A Call button: through Ohvara (the agent's cell rings first) inside the agent shell, tap-to-call outside it.
// lead / onSaved (optional): the lead the result pop-up uses (e.g. a Hot leads row) and what to do once it's saved.
export function DeedstoneCallButton({ target, className, children, label, onCall, stop = false, lead = null, onSaved = null }) {
  const start = useDeedstoneCall()
  if (!target?.phone) return null
  if (!start) {
    return <a href={telOf(target.phone)} className={className} aria-label={label} onClick={e => { if (stop) e.stopPropagation(); onCall?.() }}>{children}</a>
  }
  return (
    <button type="button" className={className} aria-label={label} onClick={e => { if (stop) e.stopPropagation(); onCall?.(); start(target, { lead, onSaved }) }}>
      {children}
    </button>
  )
}
