import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RotateCcw, UserCheck } from 'lucide-react'
import { LogoWait } from '../components/shared/Loader'
import { useAdmSource } from './data'
import { useNote } from '../template/kit'
import { Pair } from '../template/Pair1181'
import { TEAM } from '../hooks/teamReal'
import { ap } from './paths'

// P1224 — Settings › Test team (admins, desktop and phone): Test Agent's own team of made-up people. Reset puts the 12
// back with today's dates and starts Athena's check-in; "answers first" is the second leader tapping before Test Agent does.
const SAMPLE = { on: true, name: 'CC Test Agency', leader: 'Test Agent', second: 'Casey Rivers', people: 12, open: 5, charges: 0, athena: true, cap: 500, spent: 12, reset_at: null }
const money = c => `$${(Number(c || 0) / 100).toFixed(2)}`
const when = v => (v ? new Date(v).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not yet')

export function TestTeam({ phone = false }) {
  const real = useAdmSource() === 'real'
  const note = useNote()
  const [d, setD] = useState(real ? null : SAMPLE)
  const [busy, setBusy] = useState(null)
  const [last, setLast] = useState(null)
  const later = useRef(null)
  const load = useCallback(() => { if (real) TEAM.testTeam.home().then(setD, e => setD({ error: e.message })) }, [real])
  useEffect(() => { load(); return () => clearTimeout(later.current) }, [load])
  const run = async (what, f) => {
    setBusy(what)
    try { return await f() } catch (e) { note.bad(e.message); return null } finally { setBusy(null) }
  }
  const reset = () => run('reset', async () => {
    if (real) setD(await TEAM.testTeam.reset())
    setLast(null); note('Test team reset. Athena’s check-in is on its way.')
    later.current = setTimeout(load, 8000)   // her questions land a few seconds later
  })
  const answer = () => run('answer', async () => {
    const r = real ? await TEAM.testTeam.answer() : { ...SAMPLE, open: 4, answered: { by: SAMPLE.second, ask: 'Did Marcus pass?', said: 'Passed' } }
    setD(r); setLast(r.answered)
  })
  if (!d) return <LogoWait onRetry={load} />
  if (d.error || !d.on) return <p className={phone ? 'ma-empty is-glass' : 'tp-sub'} role={d.error ? 'alert' : undefined}>{d.error || 'The test team isn’t on.'}</p>
  const second = String(d.second || 'The second leader').split(' ')[0]
  const rows = [
    ['Team Leader', d.leader], ['Second leader', d.second], ['Made-up people', d.people], ['Open questions', d.open],
    ['Athena', d.athena ? `${money(d.spent)} of ${money(d.cap)} this month` : 'Off'],
    ['Charges', d.charges ? `${d.charges}: tell Claude` : 'None, never billed'], ['Last reset', when(d.reset_at)],
  ]
  const said = last && <p className={phone ? 'ma-note' : 'tp-sub'} role="status" data-tt-said>{last.by} answered “{last.said}” to: {last.ask}</p>
  if (phone) {
    return (
      <div data-test-team>
        <div className="ma-glass ma-list ma-set ma-rise">
          {rows.map(([k, v]) => <div key={k} className="ma-row"><span className="ma-grow"><b>{k}</b></span><span className="ma-val">{v}</span></div>)}
        </div>
        <div className="ma-pad">
          <Pair>
            <button type="button" className="ma-btn is-soft is-grow is-tall ma-press" disabled={!!busy || !d.open} onClick={answer}>{second} answers first</button>
            <button type="button" className="ma-btn is-solid is-grow is-tall ma-press" disabled={!!busy} onClick={reset}>{busy === 'reset' ? 'Resetting…' : 'Reset test team'}</button>
          </Pair>
        </div>
        {said}
        <p className="ma-note">Sign in as {d.leader} to use it. Nothing here reaches Saint Imperial, Discord or company numbers.</p>
      </div>
    )
  }
  return (
    <div data-test-team>
      <header className="fx-form-h"><h2>Test team</h2><p>{d.name}. Sign in as {d.leader} to use it. Nothing here reaches Saint Imperial, Discord or company numbers.</p></header>
      <ul className="tp-list">{rows.map(([k, v]) => <li key={k} className="fx-mrow"><span className="tp-grow"><b>{k}</b></span><small className="tp-num">{v}</small></li>)}</ul>
      {said}
      <p className="tp-sub"><Link to={ap('tests')}>Tests that need you</Link>: tap I’m ready and your own phone rings.</p>
      <footer className="fx-form-f"><Pair>
        <button type="button" className="tp-btn ov-ghost" disabled={!!busy || !d.open} onClick={answer}><UserCheck size={15} aria-hidden="true" />{second} answers first</button>
        <button type="button" className="tp-primary fx-accent" disabled={!!busy} onClick={reset}><RotateCcw size={15} aria-hidden="true" />{busy === 'reset' ? 'Resetting…' : 'Reset test team'}</button>
      </Pair></footer>
    </div>
  )
}
