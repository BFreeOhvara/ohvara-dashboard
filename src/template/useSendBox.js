import { useCallback, useRef, useState } from 'react'
import { useNote } from './kit'
import { useSendDm } from '../hooks/useDirectMessages'
import { whyNot } from '../lib/saveWords.js'

// P1273 — a box you type in and send. The words leave the box only once the save said yes, so nothing typed is lost
// when it fails (no internet, or the database says no). send(text) gives back, or promises, false when it didn't save;
// anything else counts as sent (the sample portal's saves give nothing back). submit() gives back whether it went.
export function useSendBox(send) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false) // a second tap before the first one is answered never sends twice
  const submit = useCallback(async e => {
    e?.preventDefault?.()
    const v = text.trim()
    if (!v || lock.current) return false
    lock.current = true
    setBusy(true)
    let ok
    try { ok = (await send(v)) !== false } catch { ok = false }
    lock.current = false
    setBusy(false)
    if (ok) setText(now => (now.trim() === v ? '' : now)) // unless they typed on meanwhile
    return ok
  }, [text, send])
  return { text, setText, busy, submit }
}

// Do it, then say it: a button's words show only once its save said yes (false = it didn't save, and already said why).
// done() runs after that (close the panel); when it didn't save the panel stays, with everything typed.
export function useSaved() {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const saved = useCallback(async (run, words, done) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    let ok
    try { ok = (await run()) !== false } catch { ok = false }
    lock.current = false
    setBusy(false)
    if (!ok) return false
    note(words)
    done?.()
    return true
  }, [note])
  return { saved, busy }
}

// A real standing line (Ohvara Support, a VA chat): true once it's saved; false, and why, when it isn't.
export function useSendLine(agentId, peerKey, me) {
  const { mutateAsync } = useSendDm(agentId, peerKey, me)
  const note = useNote()
  return useCallback(async text => {
    try { await mutateAsync(text); return true } catch (e) { note.bad(`Message not sent. ${whyNot(e)}`); return false }
  }, [mutateAsync, note])
}
