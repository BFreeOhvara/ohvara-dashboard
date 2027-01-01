import { useState } from 'react'
import { History, UserCheck, UserMinus } from 'lucide-react'
import { Chip, Drawer } from './kit'
import { LogoWait } from '../components/shared/Loader'
import { PageError } from '../components/shared/PageError'
import { ago } from '../lib/team1120'
import { hasSubs, onDay, stageWord, statesWord, subOf } from '../lib/eterna1289.js'
import { EternaCalls } from './Eterna1237'
import { Carriers } from './Person1244'
import { Policies, Submitted } from './EternaPeople1289'
import { SeePay } from './SeePay1286'
import { useEternaPerson } from './useEternaPerson1289'
import './packet1301.css'

// P1289 — somebody who came in from Eterna by themselves. Everything Eterna has for them is here to read. Until a leader taps Put on the list (or
// they sign up) nothing else happens: no message, no reminder, no Off Track, no alert about a policy. q = their row in team_tracker()'s eterna.
// P1301: somebody whose start in Eterna moved in the last 30 days goes on the list by themselves. The older ones are here, and the button says what it does.
const firstOf = n => String(n || '').split(' ')[0]
export default function EternaPerson({ q, e, rules, api, busy, act, at, real, onClose }) {
  const { d, err, load } = useEternaPerson(api, q?.id, !!q, subOf(e, q?.id, 'all').n)
  const [off, setOff] = useState(null) // "Take them off the list?", for this one person
  if (!q) return <Drawer open={false} onClose={onClose} title="" />
  const first = firstOf(q.name), facts = d ? statesWord(d.program, d.states) : [], sure = off === q.id
  return (
    <Drawer open onClose={onClose} title={q.name} sub={`${stageWord(q)} · From Eterna`}>
      <div className="t23-p t44-p" data-quiet-person={q.id}>
        <div className="t44-card e89-quiet" data-follow={sure ? 'off' : 'ask'}>
          {sure ? <p><b>Take {first} off the list?</b><small>They stay off, also when Eterna still has them. What we have about them isn’t deleted.</small></p>
            : <p><b>{first} came in from Eterna</b><small>They aren’t on the team’s list. Put them on it, and every leader sees them there, On Track or Off Track{hasSubs(e) && ', and hears when a policy needs saving'}. They don’t get a message. You can undo it for a day.</small></p>}
          <div className="t44-two">{sure ? <>
            <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => act.off(q)} data-off-yes>Take off the list</button>
            <button type="button" className="tp-btn ov-ghost" onClick={() => setOff(null)}>Keep</button>
          </> : <>
            <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={() => act.follow(q)} data-follow-them><UserCheck size={15} aria-hidden="true" />Put on the list</button>
            <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={() => setOff(q.id)} data-off-ask><UserMinus size={15} aria-hidden="true" />Take off the list</button>
          </>}</div>
        </div>
        {d?.packet?.fix && <div className="t44-card" data-quiet-fix><p><b>Eterna needs something from {first}</b></p><blockquote className="tu-says">{d.packet.fix}</blockquote></div>}
        {q.gone && <p className="t23-src" data-gone><Chip tone="mute">Gone from Eterna</Chip> Since {onDay(q.gone)}. Everything we had stays here.</p>}
        <Submitted e={e} id={q.id} />
        <SeePay key={q.id} ids={[q.id]} name={q.name} real={real} />
        {err ? <PageError part onRetry={load} /> : !d ? <LogoWait h={160} onRetry={load} /> : <>
          {hasSubs(e) && <section className="t23-sec" aria-labelledby="e89-pol"><h3 id="e89-pol">Policies{d.policies.length > 0 && ` (${d.policies.length})`}</h3><Policies list={d.policies} /></section>}
          {d.calls && <EternaCalls c={d.calls} goal={rules.close_goal} at={at} />}
          {!d.calls && (d.stats?.close != null || d.stats?.m3 != null) && <section className="t23-sec" aria-labelledby="e89-num"><h3 id="e89-num">Numbers from Eterna</h3>
            <dl className="t23-kpis"><div><dt>Close rate</dt><dd className="tm-mono">{d.stats.close != null ? `${d.stats.close}%` : '—'}</dd></div><div><dt>Still active at 3 months</dt><dd className="tm-mono">{d.stats.m3 != null ? `${d.stats.m3}%` : '—'}</dd></div></dl></section>}
          {(d.carriers.length > 0 || d.eterna) && <Carriers p={d} rules={rules} />}
          <section className="t23-sec" aria-labelledby="e89-who"><h3 id="e89-who">In Eterna</h3>
            {facts.map(t => <p key={t} className="t23-src">{t}</p>)}
            <p className="t23-src">{[d.npn ? `License number ${d.npn}` : 'No license number yet', d.email].filter(Boolean).join(' · ')}</p>
            {d.upline && <p className="t23-src" data-upline>Invited by {d.upline}</p>}
            {d.since && <p className="t23-src">Here since {onDay(d.since)}</p>}</section>
          {d.log?.length > 0 && <details className="t23-log"><summary><History size={12} aria-hidden="true" />History ({d.log.length})</summary>
            <ol>{d.log.map((g, i) => <li key={i}><span className="tp-grow">{g.text}</span><small>{[g.by && firstOf(g.by), ago(g.at).toLowerCase()].filter(Boolean).join(', ')}</small></li>)}</ol></details>}
        </>}
      </div>
    </Drawer>
  )
}
