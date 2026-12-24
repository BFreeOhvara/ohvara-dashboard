import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { board, forState, pathView } from '../lib/path1234.js'
import { todayOf } from '../lib/plan1246.js'
import { usePhone } from './m/phone'
import { useNote } from './kit'
import { CLASS46, COURSE_LINK, NEWS46, RECRUITS46, sampleChange } from './recruitSample1246.js'
import { Ctx, TABS } from './recruitCtx1246.js'
import { paths } from './paths'
import Recruit, { Hello, OldLink } from './Recruit1246'
import MRecruit from './m/MRecruit1246'

// P1246 — /template/recruit/<who>/<tab>/<open>: the recruit portal on Marcus Dunn's made-up days (first, day1, day5, behind,
// chapters, practice, failed, license, almost, ready; "old" = an old link). ?as=leader = Casey has it open. In memory only.
const RULES = {}
export default function RecruitPreview() {
  const { who } = useParams()
  return who === 'old' ? <OldLink /> : <Portal key={who} who={who} />
}
function Portal({ who }) {
  const { tab: t0, at = null } = useParams(), [q] = useSearchParams(), nav = useNavigate(), note = useNote(), phone = usePhone()
  const [raw, setMe] = useState(RECRUITS46[who] || RECRUITS46.day5), [helping, setHelping] = useState(false)
  const lead = q.get('as') === 'leader', tab = TABS.some(([k]) => k === t0) ? t0 : 'today'
  const c = useMemo(() => {
    const me = forState(raw), by = lead ? me.leader.split(' ')[0] : null
    const to = (tab, at) => paths.recruit(who, { tab, at, leader: lead }), v = pathView(me, RULES)
    const save = async (x, said) => { setMe(p => { const n = sampleChange(p, { ...x, by }); if (x.info && by) n.info_by = { ...p.info_by, ...Object.fromEntries(Object.keys(x.info).map(k => [k, by])) }; return n }); if (said) note(said) }
    return { me, by, rules: RULES, course: COURSE_LINK, t: todayOf(me, RULES), where: v.step ? `Step ${v.step.n} of ${v.step.of} · ${v.step.label}` : 'All 7 steps', board: board([...CLASS46, me], 'me'), news: NEWS46, note, save, to,
      go: (k, sub) => nav(to(k, sub)), look: i => nav(to('steps', i.stage)), help: () => setHelping(true), leave: () => nav(paths.recruitRow(who)),
      say: (said, n) => { save({ said, ...(said === 'finished' && n ? { chapters: n } : null) }); if (said === 'stuck') setHelping(true) },
      addFile: (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...p.files] })) }
  }, [raw, lead, who, nav, note])
  const all = { ...c, tab, at, helping, setHelping }
  return <Ctx.Provider value={all}>{raw.hello && !lead ? <Hello /> : phone ? <MRecruit /> : <Recruit />}</Ctx.Provider>
}
