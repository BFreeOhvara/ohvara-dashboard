import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MessageSquareText, Undo2, AlertCircle } from 'lucide-react'
import { noAnswerWords, undoWords, firstOf } from './hotList1181'
import './p1181.css'

// P1186 (Brayden, Dec 15): "Nothing happened when I clicked No answer." No answer on a hot lead now:
//   - the row leaves the list at once (before the server answers); if saving fails it comes back and the error shows;
//   - the server texts them "Is now a bad time?" (now, or at the next time we may text them) and puts them back on the
//     follow-up texts (migration 341);
//   - a toast says what went out, with Undo for 10 seconds (back in Hot leads; the text is cancelled if it hasn't gone).
// One hook for every hot list: the desktop and phone Hot leads page (Hot1181.jsx) and Reactivate's hot cards.
//   const na = useNoAnswer(rx)   na.gone(key) → hide the row · na.mark(key, leadId, name) · na.toast → render it once
const UNDO_MS = 10_000

export function useNoAnswer(rx) {
  const [gone, setGone] = useState(() => new Set())
  const [toast, setToast] = useState(null) // { k, text, tone: 'ok' | 'err', undo?: () => void }
  const timer = useRef(null)
  const say = useCallback((t, ms = UNDO_MS) => {
    clearTimeout(timer.current)
    setToast({ ...t, k: Date.now() })
    timer.current = setTimeout(() => setToast(null), ms)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  const hide = (key, on) => setGone(g => { const n = new Set(g); if (on) n.add(key); else n.delete(key); return n })

  const undo = useCallback(async (key, leadId, name) => {
    say({ text: 'Undoing…', tone: 'ok' }, 6000)
    try {
      const res = await rx.undoNoAnswer(leadId)
      hide(key, false)
      say({ text: undoWords(res, name), tone: 'ok' }, 4000)
    } catch (e) {
      say({ text: e?.message || 'Couldn’t undo that.', tone: 'err' }, 5000)
    }
  }, [rx, say])

  const mark = useCallback(async (key, leadId, name) => {
    hide(key, true)
    try {
      const res = await rx.noAnswer(leadId)
      say({ text: noAnswerWords(res, name), tone: 'ok', undo: rx.undoNoAnswer ? () => undo(key, leadId, name) : null })
    } catch (e) {
      hide(key, false)
      say({ text: `${firstOf(name)} is still here. ${e?.message || 'Couldn’t save that.'}`, tone: 'err' }, 6000)
    }
  }, [rx, say, undo])

  const el = toast && createPortal(
    <div className={`tp tp-note-toast h86-toast is-${toast.tone}`} role="status" aria-live="polite" key={toast.k} data-no-answer-toast={toast.tone}>
      {toast.tone === 'err' ? <AlertCircle size={16} aria-hidden="true" /> : <MessageSquareText size={16} aria-hidden="true" />}
      <span className="h86-toast-t">{toast.text}</span>
      {toast.undo && <button type="button" className="h86-undo" onClick={() => { const u = toast.undo; setToast(t => ({ ...t, undo: null })); u() }}><Undo2 size={14} aria-hidden="true" />Undo</button>}
    </div>, document.body)

  return { gone: key => gone.has(key), mark, toast: el }
}
