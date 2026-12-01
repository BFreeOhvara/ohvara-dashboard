import { useState } from 'react'
import { MessageSquareWarning } from 'lucide-react'
import { Drawer, Field, Seg, useNote } from './kit'
import { Select } from './Select'
import { useSampleActions } from './data'

// Feedback on the team (N-F-43): about a lead, its calls or the VA, to admin, who answers in the app. P1107: the
// call-me-back request that lived here is gone; agents reach Ohvara only through Messages -> Ohvara support.
const ABOUT = ['How a lead was handled', 'A call with my lead', 'A booking time', 'Something else']
export function FeedbackDrawer({ open, onClose, lead }) {
  const { sendFeedback } = useSampleActions()
  const note = useNote()
  const [about, setAbout] = useState(ABOUT[0])
  const [mood, setMood] = useState('fix')
  const [text, setText] = useState('')
  if (!lead) return null
  const name = `${lead.first_name} ${lead.last_name}`
  const send = () => { sendFeedback({ leadId: lead.id, who: name, about, mood, text: text.trim() }); note('Sent to Ohvara. You get the answer in Messages'); setText(''); onClose() }
  return (
    <Drawer open={open} onClose={onClose} title="Feedback on our team" sub={`About ${name}. It goes to Ohvara with this lead, its calls and who handled it.`}
      footer={<><button type="button" className="tp-primary fx-accent" disabled={!text.trim()} onClick={send}><MessageSquareWarning size={15} />Send feedback</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <div className="lc-q"><b>Is it praise or something to fix?</b><Seg role="radiogroup" label="Praise or fix" value={mood} onChange={setMood} options={[{ key: 'good', label: 'Praise' }, { key: 'fix', label: 'Something to fix' }]} /></div>
      <Field label="What about?"><Select label="What about?" value={about} onChange={setAbout} options={ABOUT} /></Field>
      <Field label="Tell us"><textarea className="tp-input fx-ta" value={text} onChange={e => setText(e.target.value)} placeholder="What happened, and what you'd like instead" /></Field>
    </Drawer>
  )
}
