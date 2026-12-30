// P1284 — does the owner's own Pay page exist right now? my_pay answers him once Pay is on for our team, and nobody else on the admin side, so another
// admin is never asked. Its own file: the name menu, the phone and search all ask.
import { thisMonth, usePay } from '../template/usePay1243'
import { useAdmSource } from './data'
import { useIsOwner } from './owner'

export function useMyPayOn() {
  const owner = useIsOwner(), src = useAdmSource()
  return !!usePay(thisMonth(), owner, src).data && owner
}
