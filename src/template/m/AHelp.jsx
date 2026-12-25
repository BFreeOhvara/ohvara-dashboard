import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MessageCircle, Bug, Download, ChevronDown, PlayCircle, Search, X } from 'lucide-react'
import { useIntro } from '../../components/agent/intro/IntroPlayer'
import { GetApp } from '../TemplateFrame'
import { ReportBug } from '../ReportBug'
import { isNativeApp } from '../../lib/native'
import { AppAbout } from '../../components/native/AppAbout'
import { isSupport } from '../support911'
import { useApp, SubPage, Row, rise } from './AppKit'
import { useThreadList } from './AMessages'
import { helpGroups, useHelp } from '../useHelp1255'

// P972 — Help as its own screen (it was the portal's drawer): message Ohvara Support first (P1107: the only way to reach
// Ohvara; no call request, no support email), report a problem, get the phone app, and short answers to what agents ask most. P974: the app's version sits at
// the very foot here, small and grey, for support (it's no longer on Account or Settings).
// P1255: only the answers this person needs, in groups, with a box to find one; search opens it on the answer (?ask=).

export function AHelp() {
  const app = useApp()
  const native = isNativeApp()
  const { threads } = useThreadList()
  const support = threads.find(isSupport)
  const [panel, setPanel] = useState(null)
  const { on, list } = useHelp(true)
  const ask = useSearchParams()[0].get('ask')
  const [open, setOpen] = useState(ask), [q, setQ] = useState('')
  const box = useRef(null), ready = list.some(h => h.id === ask)
  useEffect(() => { if (ask && ready) box.current?.querySelector(`[data-help="${ask}"]`)?.scrollIntoView({ block: 'center' }) }, [ask, ready])
  const groups = helpGroups(list, q)
  const intro = useIntro() // P1110
  const close = () => setPanel(null)
  return (
    <SubPage big title="Help" line="We answer in minutes">
      {support && (
        <button type="button" className="ma-helphero ma-press ma-rise" onClick={() => app.openSub('thread', { t: support.id })}>
          <span className="ma-helphero-ic" aria-hidden="true"><MessageCircle size={24} /></span>
          <span className="ma-grow"><b>Message Ohvara Support</b><small>Anything about your account, billing or leads</small></span>
        </button>
      )}
      <div className="ma-glass ma-list ma-rise" style={rise(1)}>
        {intro?.available && <Row onClick={() => intro.open()} lead={<span className="ma-sym is-sky"><PlayCircle size={16} aria-hidden="true" /></span>} title="Watch the intro" sub="How Ohvara works, in about a minute" />}
        <Row onClick={() => setPanel('bug')} lead={<span className="ma-sym is-coral"><Bug size={16} aria-hidden="true" /></span>} title="Report a problem" sub="Something broken or looks wrong" />
        {!native && <Row onClick={() => setPanel('app')} lead={<span className="ma-sym is-sky"><Download size={16} aria-hidden="true" /></span>} title="Get the phone app" sub="Alerts the moment a lead comes in" />}
      </div>
      <div ref={box} className="ma-rise ma-help-list" style={rise(2)}>
        {on && <label className="ma-search is-small"><Search size={18} aria-hidden="true" /><input type="search" placeholder="What do you need help with?" aria-label="Search help" value={q} onChange={e => setQ(e.target.value)} />{q && <button type="button" className="ma-ib" aria-label="Clear" onClick={() => setQ('')}><X size={18} aria-hidden="true" /></button>}</label>}
        {groups.map(([title, rows]) => (
          <section key={title || 'found'} aria-label={title || 'Answers'}>
            {title && <p className="ma-cap is-out">{title}</p>}
            <div className="ma-glass ma-list ma-faq">
              {rows.map(h => (
                <div key={h.id} className={`ma-faq-i${open === h.id ? ' is-open' : ''}`} data-help={h.id}>
                  <button type="button" className="ma-row" aria-expanded={open === h.id} onClick={() => setOpen(open === h.id ? null : h.id)}>
                    <span className="ma-grow"><b>{h.q}</b></span><ChevronDown size={18} className="ma-chev" aria-hidden="true" />
                  </button>
                  {open === h.id && <p className="ma-faq-a">{h.a}</p>}
                </div>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <p className="ma-hint">Nothing in Help for that yet. Message Ohvara Support above and we’ll answer.</p>}
      </div>
      <AppAbout style={{ margin: '22px 12px 0', textAlign: 'center', fontSize: 11 }} />
      <GetApp open={panel === 'app'} onClose={close} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Agent" />
    </SubPage>
  )
}
