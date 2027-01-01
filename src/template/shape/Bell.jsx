import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCheck, ChevronLeft, History, Megaphone } from 'lucide-react'
import { BellIcon } from '../../components/notifications/DeskBell'
import { EternaAsk } from '../Eterna1237'
import { UplineAsk } from '../Packet1301'
import { Drawer } from '../kit'
import { useBellAsks } from '../useBellAsks1233'
import { Btn } from './ui'

// P1293 — the bell. The same list as today's (days, one line each, a dot for new ones), with a line that opens exactly the person it's about, their
// agency's news to read right here, and Activity at the end of it instead of a tab of its own.
const DAYS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['earlier', 'Earlier']]
export default function Bell({ open, onClose, rings, names }) {
  const asks = useBellAsks(onClose), waits = (asks?.count || 0) + names.asks.length + names.uplines.length, go = useNavigate(), [news, setNews] = useState(null), { items: own, unread, markRead } = rings
  const items = asks?.rows.length ? [...own, ...asks.rows].sort((a, b) => new Date(b.at) - new Date(a.at)) : own
  const shut = () => { onClose(); setNews(null) }
  const pick = it => { if (it.unread) markRead([it.id]); if (it.news) { setNews(it); return } if (it.to) { shut(); go(it.to) } }
  if (news) return (
    <Drawer open={open} onClose={shut} title={news.title} sub={`From your agency · ${news.group === 'today' ? `today, ${news.time}` : news.time}`} footer={<Btn icon={ChevronLeft} onClick={() => setNews(null)} data-news-back>All notifications</Btn>}>
      <p className="nw-news" data-agency-news>{news.news.body}</p>
    </Drawer>
  )
  return (
    <Drawer open={open} onClose={shut} title="Notifications" sub={[waits > 0 && `${waits} ${waits === 1 ? 'needs' : 'need'} an answer`, unread && `${unread} new`].filter(Boolean).join(' · ') || 'You’re all caught up'}
      footer={<Btn icon={CheckCheck} onClick={() => markRead(null)} disabled={!unread} data-read-all>Mark all read</Btn>}>
      <EternaAsk asks={names.asks} busy={names.busy} onAnswer={names.answer} /><UplineAsk asks={names.uplines} busy={names.busy} onAnswer={names.pick} />
      {asks?.top}
      {DAYS.map(([key, label]) => {
        const rows = items.filter(i => i.group === key)
        return rows.length > 0 && (
          <section key={key} className="nb-group" aria-label={label}>
            <h3 className="nb-h">{label}</h3>
            <ul className="nb-list">{rows.map(it => (it.node ? <li key={it.id}>{it.node}</li> : (
              <li key={it.id}><button type="button" className={`nb-row${it.unread ? ' is-new' : ''}`} onClick={() => pick(it)} data-ring={it.kind}>
                {it.kind === 'news' ? <span className="nb-ic is-sky" style={{ '--s': '36px' }} aria-hidden="true"><Megaphone size={17} strokeWidth={2.1} /></span> : <BellIcon kind={it.kind} />}
                <span className="nb-grow"><b>{it.title}</b>{it.what && <small>{it.what}</small>}</span>
                <span className="nb-end"><small>{it.time}</small>{it.unread && <i className="nb-dot" aria-label="New" />}</span>
              </button></li>)))}</ul>
          </section>)
      })}
      <Link to="/activity" className="nw-all" onClick={shut}><History size={16} aria-hidden="true" /><span className="tp-grow">Activity<small>Everything that happened, day by day</small></span></Link>
    </Drawer>
  )
}
