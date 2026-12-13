// P1161 — is Fresh leads open to buy? Through the data door: sample portals read the sample switch, real ones the
// server's (hooks/freshReal.js). Closed = Coming soon everywhere it could be bought.
import { useFreshSide } from './data'

export const useFreshOpen = () => useFreshSide().useOpen()
