import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Loader2, CalendarCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'

// P1100 — the booking link in the aged-lead texts (portal.ohvara.com/b/<token>). No login: the token is the key, and
// the page only ever gets the person's first name, the agent's first name and open times (book_link_view). Picking a
// time books it on the agent's calendar (book_link_pick → reactivation_text_book). Times show in the visitor's zone.
// The page says Kinward (the name the texts use), never Ohvara.

const MONO = 'var(--font-mono, ui-monospace, monospace)'
const dayKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
const fmtDay = d => d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })
const fmtTime = d => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
const fmtFull = iso => new Date(iso).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data
}

const shell = { minHeight: '100vh', background: 'var(--bg-base)', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 16px' }
const panel = { width: '100%', maxWidth: 520, background: 'var(--bg-surface)', border: 'var(--border-w) solid var(--border)', borderRadius: 14, padding: '28px 24px' }
const h1 = { margin: '0 0 6px', fontSize: 22, fontWeight: 600, color: 'var(--text-primary)' }
const para = { margin: 0, fontSize: 15, color: 'var(--text-secondary)', lineHeight: 1.5 }

export default function BookLink() {
  const { token } = useParams()
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [picked, setPicked] = useState(null)
  const [dayIdx, setDayIdx] = useState(0)
  const [busy, setBusy] = useState(false)

  const load = () => rpc('book_link_view', { p_token: token }).then(setInfo)
  useEffect(() => {
    let off = false
    rpc('book_link_view', { p_token: token })
      .then(d => { if (!off) setInfo(d) })
      .catch(() => { if (!off) setError('We couldn’t load this page. Please try again in a moment.') })
    return () => { off = true }
  }, [token])

  const days = useMemo(() => {
    const map = new Map()
    for (const iso of info?.slots || []) {
      const d = new Date(iso)
      const k = dayKey(d)
      if (!map.has(k)) map.set(k, { date: d, slots: [] })
      map.get(k).slots.push({ iso, label: fmtTime(d) })
    }
    return [...map.values()]
  }, [info])

  async function pick(at) {
    setBusy(true); setError('')
    try {
      const r = await rpc('book_link_pick', { p_token: token, p_at: at })
      if (r?.ok) { setPicked(r.at || at); return }
      setError(r?.code === 'not_open' ? 'That time was just taken. Pick another one.' : 'This link is no longer active.')
      await load()
    } catch {
      setError('Something went wrong. Please try again.')
    } finally { setBusy(false) }
  }

  const agent = info?.agent || 'Your agent'
  let body
  if (!info && !error) body = <Loader2 size={22} className="animate-spin" style={{ color: 'var(--accent)' }} />
  else if (picked) body = <Done title="You’re all set" text={`${agent} will call you ${fmtFull(picked)}.`} />
  else if (!info) body = <p style={{ ...para, color: 'var(--danger)' }}>{error}</p>
  else if (!info.ok) body = <Plain title="This link isn’t active" text="Check that you opened the full link from the text message." />
  else if (info.booked_at) body = <Done title="You’re all set" text={`${agent} will call you ${fmtFull(info.booked_at)}.`} />
  else {
    const day = days[Math.min(dayIdx, days.length - 1)]
    body = (
      <>
        <h1 style={h1}>{info.first ? `Hi ${info.first}, pick a time` : 'Pick a time'}</h1>
        <p style={{ ...para, marginBottom: 20 }}>Choose a time for a quick call with {agent} about your life insurance quote.</p>
        {days.length === 0 ? <p style={para}>There are no open times right now. Reply to the text and {agent} will reach out.</p> : (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              {days.map((d, i) => (
                <button key={dayKey(d.date)} type="button" onClick={() => setDayIdx(i)} style={{
                  height: 36, padding: '0 14px', borderRadius: 999, fontSize: 13.5, fontWeight: i === dayIdx ? 600 : 500,
                  border: 'var(--border-w) solid ' + (i === dayIdx ? 'var(--accent)' : 'var(--border)'),
                  background: i === dayIdx ? 'var(--accent-dim)' : 'transparent', color: i === dayIdx ? 'var(--accent)' : 'var(--text-secondary)',
                }}>{fmtDay(d.date)}</button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 }}>
              {day?.slots.map(s => (
                <button key={s.iso} type="button" disabled={busy} onClick={() => pick(s.iso)} style={{
                  height: 42, borderRadius: 10, fontSize: 14, fontFamily: MONO, color: 'var(--text-primary)',
                  border: 'var(--border-w) solid var(--border-strong)', background: 'var(--bg-base)', opacity: busy ? 0.6 : 1,
                }}>{s.label}</button>
              ))}
            </div>
            <p style={{ margin: '14px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>Times are shown in your local time zone.</p>
          </>
        )}
        {error && <p style={{ margin: '14px 0 0', fontSize: 14, color: 'var(--danger)' }}>{error}</p>}
      </>
    )
  }

  return (
    <div style={shell}>
      <p style={{ margin: '0 0 24px', fontSize: 18, fontWeight: 600, letterSpacing: '0.02em', color: 'var(--text-primary)' }}>Kinward Protection</p>
      <div style={panel}>{body}</div>
    </div>
  )
}

function Done({ title, text }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <CalendarCheck size={34} style={{ color: 'var(--success)', marginBottom: 10 }} />
      <h1 style={h1}>{title}</h1>
      <p style={para}>{text}</p>
    </div>
  )
}

function Plain({ title, text }) {
  return (
    <div>
      <h1 style={{ ...h1, fontSize: 20 }}>{title}</h1>
      <p style={para}>{text}</p>
    </div>
  )
}
