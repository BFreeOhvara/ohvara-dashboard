import { useState } from 'react'
import { Ban, CalendarPlus, Ellipsis, Settings2, Video } from 'lucide-react'
import { BookCall } from '../TemplateFrame'
import Old, { BlockDrawer, HoursDrawer } from '../screens/Calendar'
import { useSampleAppointments, useSampleBlocks, useSampleSettings } from '../data'
import { Drawer, useNote } from '../kit'
import { trainingIn } from './agency.js'
import { beside } from './beside'
import { day } from './book.js'
import { Btn, Menu, Page } from './ui'

// P1293 — Calendar: today's week, with the one thing people come to do in blue. Working hours and days off are set now and then, so they're
// under "…" and not two buttons on the week. Their agency's trainings sit on it like a call does, and open with what it's about and the way in.
export default function Calendar() {
  const [open, setOpen] = useState(null), [at, setAt] = useState(null), { data: settings } = useSampleSettings(), { data: all } = useSampleAppointments(), appts = all.filter(a => a.kind !== 'training'), [training, setTraining] = useState(null), { data: blocked } = useSampleBlocks(), shut = () => setOpen(null)
  return (
    <Page title="Calendar" className="nw-cal"
      tools={<Btn className="is-icon" aria-label="Hours and days off" aria-haspopup="menu" aria-expanded={open === 'more'} onClick={e => { setAt(beside(e, 'below')); setOpen('more') }}><Ellipsis size={18} aria-hidden="true" /></Btn>}
      main={<Btn blue icon={CalendarPlus} onClick={() => setOpen('book')} data-book>Book a call</Btn>}>
      <div className="nw-cal-b" onClickCapture={e => { const b = e.target.closest?.('button'), t = b && trainingIn(b.getAttribute('aria-label') || b.textContent); if (t) { e.preventDefault(); e.stopPropagation(); setTraining(t) } }}><Old /></div>
      <Training t={training} onClose={() => setTraining(null)} />
      <Menu open={open === 'more'} at={at} onClose={() => setOpen(null)} label="Hours and days off" rows={[
        { key: 'hours', icon: Settings2, label: 'Your hours', sub: 'When people can book you', onClick: () => setOpen('hours') },
        { key: 'block', icon: Ban, label: 'Block a day', sub: 'Nobody can book you then', onClick: () => setOpen('block') }]} />
      <BookCall open={open === 'book'} onClose={() => setOpen(null)} />
      <HoursDrawer key={open === 'hours' ? 'h1' : 'h0'} open={open === 'hours'} onClose={shut} settings={settings} appts={appts} />
      <BlockDrawer key={open === 'block' ? 'b1' : 'b0'} open={open === 'block'} onClose={shut} appts={appts} blocked={blocked} />
    </Page>
  )
}
function Training({ t, onClose }) {
  const note = useNote(), [kept, setKept] = useState(t), x = t || kept
  if (t && t !== kept) setKept(t)
  if (!x) return null
  const at = new Date(x.iso), time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: x.tz })
  return (
    <Drawer open={!!t} onClose={onClose} title={x.who} sub={`Training · ${day(at.toLocaleDateString('en-CA', { timeZone: x.tz }))}, ${time} · ${x.mins} minutes`}
      footer={<Btn blue icon={Video} onClick={() => { onClose(); note('It opens the training in a new tab. Sample only') }} data-join>Join</Btn>}>
      <p className="nw-news" data-training>{x.about}</p><p className="nw-quiet">With {x.by}</p>
    </Drawer>
  )
}
