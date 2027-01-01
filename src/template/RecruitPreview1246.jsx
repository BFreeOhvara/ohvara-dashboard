import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { usePhone } from './m/phone'
import { useNote } from './kit'
import { CLASS46, NEWS46, RECRUITS46, sampleChange } from './recruitSample1246.js'
import { Ctx, TABS, portalOf, stuckOn } from './recruitCtx1246.js'
import { sampleMine, sayForms } from './formsSample1239.js'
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
  const [raw, setMe] = useState(() => sampleMine(RECRUITS46[who] || RECRUITS46.day5)), [helping, setHelping] = useState(false)
  const lead = q.get('as') === 'leader', tab = TABS.some(([k]) => k === t0) ? t0 : 'today'
  const c = useMemo(() => {
    const by = lead ? raw.leader.split(' ')[0] : null
    const to = (tab, at) => paths.recruit(who, { tab, at, leader: lead })
    const save = async (x, said) => { setMe(p => { const n = x.forms ? sayForms(p, x) : sampleChange(p, { ...x, by }); if (x.info && by) n.info_by = { ...p.info_by, ...Object.fromEntries(Object.keys(x.info).map(k => [k, by])) }; return n }); if (said) note(said) }
    const p = portalOf({ me: raw, rules: RULES, group: CLASS46, news: NEWS46 }, by)
    return { ...p, sample: true, note, save, to,
      go: (k, sub) => nav(to(k, sub)), look: i => nav(to('steps', i.stage)), help: () => setHelping(true), leave: () => nav(paths.recruitRow(who)), signOut: () => note('Sign out works once you sign in for real'),
      say: (said, n) => { save({ said, ...(said === 'finished' && n ? { chapters: n } : null), ...(said === 'stuck' ? { stuck: stuckOn(p.t, n) } : null) }); if (said === 'stuck') setHelping('stuck') },
      addFile: (kind, f) => setMe(p => ({ ...p, files: [{ id: `${kind}${p.files.length}`, kind, name: f.name, at: new Date().toISOString() }, ...p.files] })) }
  }, [raw, lead, who, nav, note])
  const all = { ...c, tab, at, helping, setHelping }
  return <Ctx.Provider value={all}>{raw.hello && !lead ? <Hello /> : phone ? <MRecruit /> : <Recruit />}</Ctx.Provider>
}
