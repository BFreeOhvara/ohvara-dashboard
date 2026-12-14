// P1011 — can Servicing be started? Through the data door: sample portals read the sample switch, real ones the
// server's (hooks/servicingReal.js). Closed = Coming soon everywhere it could be started.
import { useServicingSide } from './data'

export const useServicingOpen = () => useServicingSide().useOpen()
