import { CalendarCheck2, Megaphone } from 'lucide-react'
import { goLiveOf } from '../../lib/liveDay'
import { useSampleBilling } from '../data'

// P1302 — what only tells them something: one quiet line under the date, the newest one. A tap opens it, with the older ones behind it; the rest is in the
// bell. A Team Leader writes one here too. It is the top of TeamNews (Announce1242.jsx), which keeps the sheet and the form.
export default function NewsLine({ news, card, line, live, open, write }) {
  const { data: bill } = useSampleBilling(), a = news.leader ? live[0] : card || line, day = goLiveOf(bill)
  return (
    <p className="nw-news" data-news-top={a ? 'line' : 'none'}>
      {a ? <button type="button" onClick={() => { if (!news.leader) news.api.read(a.id); open('all') }} data-news-open><Megaphone size={17} aria-hidden="true" /><span>{a.title}</span></button>
        : day ? <span data-testid="go-live"><CalendarCheck2 size={17} aria-hidden="true" /><span>{day}</span></span>
        : news.rows.length > 0 && <button type="button" onClick={() => open('all')} data-news-past><Megaphone size={17} aria-hidden="true" /><span>Team news</span></button>}
      {news.leader && <button type="button" onClick={write} data-news-new>Write to your team</button>}
    </p>
  )
}
