import { useEffect, useState } from 'react'
import { takeSheet } from '../../lib/appArrival'
import { arrivalOf } from './arrivalLive'
import { GetApp } from '../../template/TemplateFrame'

// Mounted once in each portal (agent, Fulfillment, admin). Opens the same Get the app pop-up as the menu, by itself,
// on every phone-browser sign-in / visit until the account has opened the phone app (P1221, lib/appArrival.js).
// Never in the phone app; computers unchanged.
export function ArrivalGetApp({ account }) {
  const userId = account?.live ? account.id : null
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!userId) return undefined
    let on = true
    arrivalOf(userId).then(d => { if (on && d.sheet && takeSheet(userId)) setOpen(true) })
    return () => { on = false }
  }, [userId])
  return <GetApp open={open} onClose={() => setOpen(false)} />
}
