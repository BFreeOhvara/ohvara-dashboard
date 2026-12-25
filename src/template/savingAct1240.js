import { useState } from 'react'
import { useNote } from './kit'

// P1240: one button tapped on a policy that needs saving: do it, show the fresh list, say what happened. (P1270 uses it too.)
export function useAct(put, reload) {
  const note = useNote(), [busy, setBusy] = useState(false)
  const go = async (f, said) => {
    setBusy(true)
    try { const d = await f(); put(d); if (said) note(said); return true } catch (e) { note.bad(e.message); reload(); return false } finally { setBusy(false) }
  }
  return [busy, go]
}
