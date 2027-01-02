import { useState, useSyncExternalStore } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Megaphone, Trophy, ChevronRight, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Drawer, Field, Switch, Avatar, Chip, useNote } from './kit'
import { Select } from './Select'
import { useDataSource } from './data'
import { useTeamTab } from './useTeamPage'
import { useRealNews } from '../hooks/news1242'
import { SAMPLE_NEWS_API, SAMPLE_NOW, sampleSub, sampleSnap, sampleBoard } from './announceSample1242.js'
import { GOALS, TITLE_MAX, BODY_MAX, PRIZE_MAX, BELL_A_DAY, isContest, isOver, standings, scoreWord, awayLine, resultLine, whenWord, endsWord, readWord, endDays, problem, memberView } from '../lib/announce1242.js'
import './announce1242.css'

// P1242 (Quincy's doc, Dec 23) — announcements from a Team Leader. A teammate sees the newest unread one as one card at the
// top of Overview until "Got it" or it ends; a contest they've read stays as one slim line until it ends. A leader sees one
// slim line: what's up, how many read it, and New. Past ones sit behind "Past announcements". No tab of its own.
// On a real account it shows only once the team is switched on (migration 371).

export function useNews(watch, want = true) {
  const real = useDataSource() === 'real'
  const tab = useTeamTab()
  const rows = useSyncExternalStore(sampleSub, sampleSnap, sampleSnap)
  const live = useRealNews(real && want && tab.visible, watch)
  if (real) return live ? { ...live, said: '' } : { on: false, rows: [], now: 0 }
  const on = tab.visible
  return { on, said: '. Sample only', leader: tab.show, discord: tab.kind === 'house', now: SAMPLE_NOW, api: SAMPLE_NEWS_API,
    alertsLeft: Math.max(0, BELL_A_DAY - rows.filter(a => whenWord(a.at, SAMPLE_NOW).startsWith('Today')).length),
    rows: on ? rows.map(a => ({ ...a, board: sampleBoard(a, tab.show) })) : [] }
}

const Icon = ({ a }) => <span className={`an42-ic${isContest(a) ? ' is-goal' : ''}`} aria-hidden="true">{isContest(a) ? <Trophy size={17} /> : <Megaphone size={17} />}</span>

function Top3({ a, over }) {
  const top = standings(a.board, a.goal).slice(0, 3)
  return (
    <div className="an42-top" data-top={top.length}>
      {top.length > 0 && <ol>{top.map(p => (
        <li key={p.id} className={p.you ? 'is-you' : undefined}><span className="an42-n tm-mono">{p.place}</span><Avatar name={p.name} id={p.id} /><b>{p.name}</b><span className={a.goal === 'ap' ? 'tm-mono' : 'tp-num'}>{scoreWord(p, a.goal)}</span></li>
      ))}</ol>}
      <p className="an42-away">{over ? resultLine(a.board, a.goal) : awayLine(a.board, a.goal)}</p>
    </div>
  )
}
const Prize = ({ a }) => (a.prize ? <p className="an42-prize"><b>Prize from {a.by === 'You' ? 'you' : a.by}:</b> {a.prize}</p> : null)

// The whole announcement, in the drawer. Leaders get Edit, End now and Delete.
function Item({ a, now, leader, onEdit, api, said }) {
  const note = useNote()
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const over = isOver(a, now)
  const run = async (fn, done) => { setBusy(true); try { await fn(); note(`${done}${said}`) } catch (e) { note.bad(e.message || 'That didn’t work. Try again.') } setBusy(false) }
  return (
    <article className="an42-item" data-news={a.id} data-over={over ? '1' : '0'}>
      <header><Icon a={a} /><span className="tp-grow"><h3>{a.title}</h3><small>{a.by} · {whenWord(a.at, now)}{endsWord(a, now) ? ` · ${endsWord(a, now)}` : ''}</small></span>{leader && <Chip tone="mute">{readWord(a)}</Chip>}</header>
      {a.picture && <img className="an42-pic" src={a.picture} alt="" />}
      {a.body && <p className="an42-body">{a.body}</p>}
      {isContest(a) && <><Prize a={a} /><Top3 a={a} over={over} /></>}
      {leader && (ask
        ? <div className="an42-acts"><span>Delete it for everyone?</span><button type="button" className="tp-btn tp-danger" disabled={busy} onClick={() => run(() => api.remove(a.id), 'Deleted')}>Delete</button><button type="button" className="tp-btn ov-ghost" onClick={() => setAsk(false)}>Keep</button></div>
        : <div className="an42-acts">
          {!over && <button type="button" className="fx-pillbtn" onClick={() => onEdit(a)}><Pencil size={13} aria-hidden="true" />Edit</button>}
          {!over && <button type="button" className="fx-pillbtn" disabled={busy} onClick={() => run(() => api.end(a.id), 'Ended')}>End now</button>}
          <button type="button" className="fx-pillbtn" onClick={() => setAsk(true)}><Trash2 size={13} aria-hidden="true" />Delete</button>
        </div>)}
    </article>
  )
}

const END_WORDS = [['today', 'Tonight'], ['friday', 'Friday'], ['sunday', 'Sunday'], ['month', 'End of the month'], ['pick', 'Pick a day']]
function NewsForm({ edit, onClose, news }) {
  const note = useNote()
  const days = endDays(news.now)
  const [v, setV] = useState(() => ({ id: edit?.id, title: edit?.title || '', body: edit?.body || '', picture: edit?.picture || '', path: edit?.path || '', had: edit?.path || '', file: null, goal: edit?.goal || '', prize: edit?.prize || '', end: edit?.ends_at ? endDays(Date.parse(edit.ends_at)).today : '', discord: false, ...(news.recruits ? { recruits: edit?.recruits === true } : null) }))
  const [pick, setPick] = useState(edit?.ends_at ? 'pick' : '')
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const set = patch => setV(x => ({ ...x, ...patch }))
  const bad = problem(v, news.now)
  const goal = !!v.goal
  const { alertsLeft } = news
  const choose = k => { setPick(k); set({ end: k === 'pick' || !k ? '' : days[k] }) }
  const photo = f => {
    if (!f) return
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type) || f.size > 5e6) { note.bad('Pick a JPG, PNG or WebP picture under 5 MB.'); return }
    const r = new FileReader(); r.onload = () => set({ picture: String(r.result), file: f }); r.readAsDataURL(f)
  }
  const save = async () => {
    setTried(true); if (bad) return
    setBusy(true)
    try { await news.api.save(v); note(`${edit ? 'Saved' : 'Posted to your team'}${news.said}`); onClose() } catch (e) { note.bad(e.message || 'That didn’t save. Try again.') }
    setBusy(false)
  }
  return (
    <Drawer open onClose={onClose} title={edit ? 'Edit announcement' : 'New announcement'} sub="Shows at the top of your team’s Overview"
      footer={<><button type="button" className="tp-primary fx-accent" data-news-save disabled={busy} onClick={save}>{edit ? 'Save' : 'Post'}</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Cancel</button></>}>
      <div className="an42-form">
        <Field label="Title"><input className="tp-input" value={v.title} maxLength={TITLE_MAX} placeholder="Most sales by Friday" onChange={e => set({ title: e.target.value })} /></Field>
        <Field label={goal ? 'What to tell them (optional)' : 'What to tell them'}><textarea className="tp-input" rows={4} maxLength={BODY_MAX} value={v.body} onChange={e => set({ body: e.target.value })} /></Field>
        <div className="an42-two">
          <div className="tp-field"><span>Contest</span><Select label="Contest" value={v.goal} options={GOALS.map(([value, label]) => ({ value, label }))} onChange={k => set({ goal: k })} /></div>
          <div className="tp-field"><span>{goal ? 'Ends' : 'Ends (optional)'}</span><Select label="Ends" value={pick} options={[...(goal ? [] : [{ value: '', label: 'When I end it' }]), ...END_WORDS.map(([value, label]) => ({ value, label }))]} onChange={choose} placeholder="Pick a day" /></div>
        </div>
        {pick === 'pick' && <Field label="End day"><input type="date" className="tp-input" min={days.today} value={v.end} onChange={e => set({ end: e.target.value })} /></Field>}
        {goal && <>
          <p className="an42-hint">Counts sales from {edit?.goal ? 'the day you posted it' : 'the start of today'} until midnight Central on the end day, the same sales as your leaderboard. It ends by itself.</p>
          <Field label="Prize (optional)" hint="Your words, and yours to give. Ohvara doesn’t pay or send prizes."><input className="tp-input" value={v.prize} maxLength={PRIZE_MAX} onChange={e => set({ prize: e.target.value })} /></Field>
        </>}
        {v.picture
          ? <div className="an42-picbox"><img src={v.picture} alt="Your picture" /><button type="button" className="fx-pillbtn" onClick={() => set({ picture: '', path: '', file: null })}><X size={14} aria-hidden="true" />Remove picture</button></div>
          : <label className="fx-pillbtn an42-add"><ImagePlus size={15} aria-hidden="true" />Add a picture<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => photo(e.target.files?.[0])} /></label>}
        {news.recruits && <div className="an42-disc"><span className="tp-grow"><b>Recruits see it too</b><small>People getting licensed get it in their portal.</small></span><Switch on={v.recruits} label="Recruits see it too" onChange={on => set({ recruits: on })} /></div>}
        {!edit && news.discord && <div className="an42-disc"><span className="tp-grow"><b>Post it in Discord too</b><small>Goes to your team’s Discord once.</small></span><Switch on={v.discord} label="Post it in Discord too" onChange={on => set({ discord: on })} /></div>}
        {!edit && <p className="an42-hint" data-alerts={alertsLeft}>{alertsLeft > 0 ? 'Your team also gets one alert in the bell.' : `Your team already got ${BELL_A_DAY} alerts today, so this one shows on Overview only.`}</p>}
        {tried && bad && <p className="an42-bad" role="alert">{bad}</p>}
      </div>
    </Drawer>
  )
}

function NewsDrawer({ open, onClose, news, one, onNew, onEdit }) {
  const live = news.rows.filter(a => !isOver(a, news.now)); const past = news.rows.filter(a => isOver(a, news.now))
  const show = one ? news.rows.filter(a => a.id === one) : []
  const item = a => <Item key={a.id} a={a} now={news.now} leader={news.leader} api={news.api} said={news.said} onEdit={onEdit} />
  return (
    <Drawer open={open} onClose={onClose} title={show.length ? 'Announcement' : 'Announcements'} sub="From your Team Leaders"
      footer={<>{news.leader && <button type="button" className="tp-primary fx-accent" onClick={onNew}><Plus size={15} aria-hidden="true" />New announcement</button>}<button type="button" className="tp-btn ov-ghost" onClick={onClose}>Close</button></>}>
      <div className="an42-list">
        {show.length ? show.map(item) : <>
          {live.map(item)}
          {past.length > 0 && <h4>Past announcements</h4>}
          {past.map(item)}
          {!news.rows.length && <p className="an42-hint">Nothing posted yet.</p>}
        </>}
      </div>
    </Drawer>
  )
}

// The top of Overview (desktop and phone). A bell alert opens /agent?announcement=<id>.
export function TeamNews({ phone = false, Top = null }) { // Top (P1302) = the new look's own line in place of the card; the sheet and the form stay here
  const news = useNews()
  const loc = useLocation(); const nav = useNavigate()
  const linked = new URLSearchParams(loc.search).get('announcement')
  const [open, setOpen] = useState(null)       // null | 'all' | an id
  const [form, setForm] = useState(null)       // null | 'new' | an announcement
  if (!news.on) return null
  const { card, more, line, live } = memberView(news.rows, news.now)
  const shut = () => {
    const id = linked || open
    if (id && id !== 'all' && !news.leader) news.api.read(id)   // opening it is reading it
    setOpen(null)
    if (linked) { const p = new URLSearchParams(loc.search); p.delete('announcement'); nav({ pathname: loc.pathname, search: p.toString() }, { replace: true }) }
  }
  const box = `${phone ? 'ma-glass ma-rise is-phone' : 'fx-tile'} an42`
  const slim = (a, small, right) => (
    <section className={`${box} is-slim`} aria-label="Team announcements" data-news-top="line">
      <button type="button" className="an42-open" onClick={() => setOpen(a && !news.leader ? a.id : 'all')}>
        {a ? <Icon a={a} /> : <span className="an42-ic" aria-hidden="true"><Megaphone size={17} /></span>}
        <span className="tp-grow"><b>{a ? a.title : 'Team announcements'}</b><small>{small}</small></span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>{right}
    </section>
  )
  let top = null
  if (Top) top = <Top news={news} card={card} line={line} live={live} open={setOpen} write={() => setForm('new')} />
  else if (news.leader) {
    const a = live[0]
    top = slim(a, a ? [readWord(a), endsWord(a, news.now), live.length > 1 ? `${live.length - 1} more up` : ''].filter(Boolean).join(' · ') : 'Nothing up right now', <button type="button" className="fx-pillbtn" data-news-new onClick={() => setForm('new')}><Plus size={14} aria-hidden="true" />New</button>)
  } else if (card) {
    top = (
      <section className={`${box}${isContest(card) ? ' is-contest' : ''}${card.picture ? ' has-pic' : ''}`} aria-labelledby="an42-h" data-news-top="card">
        {card.picture && <img className="an42-pic" src={card.picture} alt="" />}
        <div className="an42-main">
          <header><Icon a={card} /><span className="tp-grow"><h2 id="an42-h">{card.title}</h2><small>{card.by} · {whenWord(card.at, news.now)}{endsWord(card, news.now) ? ` · ${endsWord(card, news.now)}` : ''}</small></span></header>
          {card.body && <p className="an42-body">{card.body}</p>}
          <Prize a={card} />
          <div className="an42-acts">
            <button type="button" className="fx-pillbtn" data-news-ok onClick={() => news.api.read(card.id)}>Got it</button>
            <button type="button" className="an42-link" onClick={() => setOpen('all')}>{more ? `${more} more` : 'Past announcements'}</button>
          </div>
        </div>
        {isContest(card) && <Top3 a={card} />}
      </section>
    )
  } else if (line) top = slim(line, `${awayLine(line.board, line.goal)} · ${endsWord(line, news.now)}`)
  return <>
    {top}
    <NewsDrawer open={!!open || !!linked} one={linked || (open === 'all' ? null : open)} onClose={shut} news={news} onNew={() => { setOpen(null); setForm('new') }} onEdit={a => { setOpen(null); setForm(a) }} />
    {form && <NewsForm key={form.id || 'new'} edit={form === 'new' ? null : form} onClose={() => setForm(null)} news={news} />}
  </>
}

// The quiet way back at the foot of Overview, once there's nothing to show at the top.
export function PastNews({ phone = false }) {
  const news = useNews(false)
  const [open, setOpen] = useState(false)
  const { card, line } = memberView(news.rows, news.now)
  if (!news.on || news.leader || card || line || !news.rows.length) return null
  return <div className={`an42-foot${phone ? ' is-phone' : ''}`}><button type="button" className="an42-link" data-news-past onClick={() => setOpen(true)}>Past announcements</button><NewsDrawer open={open} onClose={() => setOpen(false)} news={news} /></div>
}
