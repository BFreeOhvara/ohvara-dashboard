import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CircleDashed, Phone, X } from 'lucide-react'
import { LogoWait } from '../components/shared/Loader'
import { useAdmSource } from './data'
import { Pair } from '../template/Pair1181'
import { SubPage } from '../template/m/AppKit'
import { OWNER_TESTS } from '../hooks/ownerTestsReal1279'
import { SAMPLE_DONE, SAMPLE_STEPS, SAMPLE_TESTS, TESTS, cardOf } from '../lib/ownerTests1279'
import './tests1279.css'

// P1279 — Tests that need you (admins, desktop and phone). One button, I'm ready: Ohvara rings your own phone, then reads
// its own records and says It works, or what broke. The only question is the one a machine can't answer.
const TITLE = 'Tests that need you'
const LINE = 'Tap I’m ready. Ohvara does the rest and checks it.'
const EVERY = 1500

function useTests() {
  const real = useAdmSource() === 'real'
  const [tests, setTests] = useState(real ? null : SAMPLE_TESTS)
  const [failed, setFailed] = useState('')
  const [stop, setStop] = useState({})     // key: why it can't start right now
  const [busy, setBusy] = useState('')
  const tapped = useRef(false)
  const timers = useRef([])
  const load = useCallback(async () => {
    if (!real) return
    try { setTests(await OWNER_TESTS.list()); setFailed('') } catch (e) { setFailed(e.message) }
  }, [real])
  useEffect(() => { load(); const all = timers.current; return () => all.forEach(clearTimeout) }, [load])

  // Can it go? Asked once, so a robot that's gone is said before the tap, not after it.
  const keys = (tests || []).map(t => t.key).join()
  useEffect(() => {
    if (!real || !keys) return undefined
    let on = true
    for (const k of keys.split(',')) OWNER_TESTS.ready(k).then(() => on && setStop(s => ({ ...s, [k]: '' })), e => on && setStop(s => ({ ...s, [k]: e.message })))
    return () => { on = false }
  }, [real, keys])

  // While a test is going, ask how it's getting on. He may be on this very phone, so ask again the moment he comes back.
  const going = (tests || []).some(t => t.run?.open)
  useEffect(() => {
    if (!real || !going) return undefined
    const every = setInterval(load, EVERY)
    const back = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', back)
    return () => { clearInterval(every); document.removeEventListener('visibilitychange', back) }
  }, [real, going, load])

  const play = key => {
    const put = run => setTests(ts => ts.map(t => (t.key === key ? { ...t, run } : t)))
    timers.current = [...SAMPLE_STEPS.map((step, i) => setTimeout(() => put({ id: 's', open: true, step }), i * 1200)), setTimeout(() => put({ id: 's', ...SAMPLE_DONE }), SAMPLE_STEPS.length * 1200)]
  }
  const start = async key => {
    if (tapped.current || going) return   // a double tap is one tap
    tapped.current = true; setBusy(key); setStop(s => ({ ...s, [key]: '' }))
    try { if (real) await OWNER_TESTS.start(key); else play(key) } catch (e) { setStop(s => ({ ...s, [key]: e.message })) }
    await load()
    tapped.current = false; setBusy('')
  }
  const heard = async (t, yes) => {
    if (!real) { setTests(ts => ts.map(x => (x.key === t.key ? { ...x, run: { ...x.run, heard: yes } } : x))); return }
    setBusy(t.key)
    try { setTests(await OWNER_TESTS.heard(t.run.id, yes)) } catch (e) { setStop(s => ({ ...s, [t.key]: e.message })) }
    setBusy('')
  }
  return { tests, failed, stop, busy, load, start, heard }
}

function TestCard({ t, why, busy, start, heard, phone }) {
  const words = TESTS[t.key], c = cardOf(t)
  if (!c) return null
  const going = c.state === 'going' || busy
  const main = phone ? 'ma-btn is-solid is-tall ma-press' : 'tp-primary fx-accent'
  const soft = phone ? 'ma-btn is-soft is-tall ma-press' : 'tp-btn ov-ghost'
  return (
    <article className={`t79${phone ? ' ma-glass ma-rise' : ''}`} data-test-card={t.key} data-state={c.state}>
      <h3>{words.title}</h3>
      <p>{words.about(t.cell)}</p>
      <div aria-live="polite">
        {c.head && (
          <div className={`t79-now is-${c.state}`}>
            <b>{c.state === 'going' && <Phone size={17} aria-hidden="true" />}{c.state === 'works' && <Check size={18} aria-hidden="true" />}{c.state === 'broke' && <X size={18} aria-hidden="true" />}{c.head}</b>
            {c.checks.length > 0 && (
              <ul>{c.checks.map(([w, ok]) => (
                <li key={w} className={ok ? 'is-ok' : ok === false ? 'is-bad' : ''}>
                  {ok ? <Check size={15} aria-hidden="true" /> : ok === false ? <X size={15} aria-hidden="true" /> : <CircleDashed size={15} aria-hidden="true" />}
                  <span>{w}{ok === false && <em>: no</em>}{ok === null && <em>: not reached</em>}</span>
                </li>
              ))}</ul>
            )}
            <span>{c.line}</span>
          </div>
        )}
        {why && c.state !== 'going' && <p className="t79-stop" role="alert">{why}</p>}
      </div>
      {c.ask
        ? <div className="t79-ask"><b>{c.ask}</b><Pair>
          <button type="button" className={soft} disabled={busy} onClick={() => heard(t, false)}>No</button>
          <button type="button" className={main} disabled={busy} onClick={() => heard(t, true)}>Yes, I heard it</button>
        </Pair></div>
        : <button type="button" className={`${main} t79-go`} disabled={going || (!!why && c.state === 'idle')} onClick={() => start(t.key)}>{c.state === 'going' ? 'Going…' : busy ? 'Starting…' : 'I’m ready'}</button>}
      <small>{words.limit}</small>
    </article>
  )
}

function Tests({ phone = false }) {
  const { tests, failed, stop, busy, load, start, heard } = useTests()
  if (!tests) return failed ? <p className={phone ? 'ma-empty is-glass' : 'tp-sub'} role="alert">{failed}</p> : <LogoWait h={240} onRetry={load} />
  if (!tests.length) return <p className={phone ? 'ma-empty is-glass' : 'tp-sub'} data-no-tests>Nothing needs you right now.</p>
  return tests.map(t => <TestCard key={t.key} t={t} why={stop[t.key]} busy={busy === t.key} start={start} heard={heard} phone={phone} />)
}

export const TestsPage = () => (
  <div className="tp-page adm-work">
    <section className="fx-tile fx-panel" aria-label={TITLE}><div className="fx-form">
      <header className="fx-form-h"><h2>{TITLE}</h2><p>{LINE}</p></header>
      <Tests />
    </div></section>
  </div>
)
export const ATestsAdm = () => <SubPage big title={TITLE} line={LINE}><Tests phone /></SubPage>
