// P1300 — what the pieces of the way to the first sale need (RecruitParts1246.jsx), the same for both looks: the card on today's Overview
// (WayCard1300.jsx) and First sale in the new one (shape/FirstSale.jsx). What the recruit's portal opens as a page opens here in a sheet.
import { useMemo, useState } from 'react'
import { useNote } from './kit'
import { wayOf } from '../lib/way1300.js'
import { portalOf } from './recruitCtx1246.js'

const STAGE = { start: 'start', license: 'start', join: 'join', train: 'train', calls: 'train' }
// small = today's plain card; the new look has the big blue one, like the recruit's portal there.
export function useWayPage({ data, run }, small = true) {
  const note = useNote(), [open, setOpen] = useState(null), [helping, setHelping] = useState(false)
  const c = useMemo(() => {
    const p = portalOf(data), way = wayOf(p.me, p.rules)
    const todo = async (fn, said) => { try { await run(fn); if (said) note(said); return true } catch (e) { note.bad(e.message); return false } }
    return { ...p, t: way.t, way, small, agent: true, note, pick: null,
      mail: p.me.held ? { to: p.me.sign_in, send: () => run(async api => { await api.resend(); return null }) } : null, // the group links, their leader's phone and Eterna wait for it
      save: (x, said) => todo(api => api.save(x), said),
      addFile: (kind, f) => todo(async api => { await api.addFile(kind, f); return api.home() }, 'File added'),
      openFile: f => todo(async api => { window.location.assign(await api.openFile(f.id)); return null }),
      go: (tab, at) => setOpen(tab === 'info' ? { info: at } : tab === 'steps' ? { step: STAGE[at] || at } : null), look: i => setOpen({ step: STAGE[i.stage] || 'train' }), help: () => setHelping(true) }
  }, [data, run, note, small])
  return { c, open, setOpen, helping, setHelping }
}
