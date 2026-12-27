import { useState } from 'react'
import { Sure } from './Sure'

// P1278 — const [confirm, box] = useSure(); render {box}. `await confirm(answer)` is true only after they said it again.
export function useSure() {
  const [open, setOpen] = useState(null)
  const confirm = yes => new Promise(done => setOpen({ yes, done }))
  const end = v => { setOpen(null); open?.done(v) }
  return [confirm, open && <Sure key={String(open.yes)} yes={open.yes} onEnd={end} />]
}
