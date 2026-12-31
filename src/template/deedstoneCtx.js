// P916 — the agent portal's Call through Kinward: DeedstoneCallProvider (DeedstoneCall.jsx) puts start(target) here.
import { createContext, useContext } from 'react'
export const DeedstoneCallCtx = createContext(null)
export const useDeedstoneCall = () => useContext(DeedstoneCallCtx)
// P1298 — a call that goes on after they hid its sheet: { name, talking, show }. Only the new look asks, for its strip on every page.
export const DeedstoneNowCtx = createContext(null)
export const useDeedstoneNow = () => useContext(DeedstoneNowCtx)
