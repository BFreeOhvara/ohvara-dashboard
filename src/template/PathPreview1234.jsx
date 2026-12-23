import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import MyPath from './MyPath1234'
import { CLASS, RECRUITS, dayOf } from './pathSample1234.js'
import { COSTS, chapterBlocks, forState } from '../lib/path1234.js'

const RULES = { path: { course_link: 'https://xcelsolutions.com' } }

// P1234 — /template/path/<who>: My Path on made-up recruits (new, marcus, booked, result, failed, passed, licensed, gone).
// ?open=stuck|board|chapters|info opens that sheet. Everything stays in this tab.
function change(p, c) {
  const at = new Date().toISOString(), today = dayOf(0)
  const n = { ...p, done: { ...p.done }, dates: { ...p.dates } }
  const upTo = k => { const have = new Map((p.course?.list || []).map(x => [x.n, x])); n.course = { src: 'self', at, list: chapterBlocks(p.course).filter(x => x.n <= k + 1).map(x => (x.n <= k ? { ...have.get(x.n), n: x.n, start: x.start || today, end: x.end || today } : { n: x.n, start: today, end: null })) } }
  if (c.chapters != null) upTo(c.chapters)
  if (c.info) { n.info = c.info; n.done.info = { at }; if (c.info.email) n.done.new_email = { at }; n.done.profile = { at }; if (c.info.npn) n.done.npn_issued = { at } }
  if (c.recording) { if (c.on) n.done[`rec_${c.recording}`] = { at }; else delete n.done[`rec_${c.recording}`] }
  if (c.reminders != null) n.reminders = c.reminders
  if (c.done) {
    n.done[c.done] = { at }
    if (c.done === 'course_start') { n.dates.course_start = today; n.course = { src: 'self', at, list: [{ n: 1, start: today, end: null }] } }
    if (c.done === 'exam_booked') { delete n.dates.said_result; if (p.step === 'studying' && n.dates.exam_result) n.dates.retake_at = c.date; else { n.dates.exam_at = c.date; n.step = 'exam' } }
    if (c.done === 'fingerprints_booked') n.dates.fingerprints_at = c.date
    if (c.done === 'npn_issued') n.step = 'contracting'
  }
  if (c.result) {
    n.dates.said_result = true; n.dates.exam_result = c.result
    if (c.result === 'passed') { n.done.exam_passed = { at }; n.step = 'passed' } else { delete n.done.exam_booked; delete n.dates.retake_at; n.step = 'studying' }
  }
  return n
}
export default function PathPreview() {
  const { who } = useParams()
  const [q] = useSearchParams()
  const [me, setMe] = useState(RECRUITS[who] || RECRUITS.marcus)
  return (
    <main className="tp p34-page"><MyPath me={forState(me)} group={CLASS} costs={COSTS} rules={RULES} sheet={q.get('open')} api={{
      save: async c => setMe(p => change(p, c)), openFile: async () => { throw new Error('Sample only') },
      addFile: async (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name }, ...p.files] })),
    }} /></main>
  )
}
