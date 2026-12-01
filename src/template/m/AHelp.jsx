import { useState } from 'react'
import { MessageCircle, Bug, Download, ChevronDown, PlayCircle } from 'lucide-react'
import { useIntro } from '../../components/agent/intro/IntroPlayer'
import { GetApp } from '../TemplateFrame'
import { ReportBug } from '../ReportBug'
import { isNativeApp } from '../../lib/native'
import { AppAbout } from '../../components/native/AppAbout'
import { isSupport } from '../support911'
import { useApp, SubPage, Row, rise } from './AppKit'
import { useThreadList } from './AMessages'
import { FAQ } from '../helpFaq'

// P972 — Help as its own screen (it was the portal's drawer): message Ohvara Support first (P1107: the only way to reach
// Ohvara; no call request, no support email), report a problem, get the phone app, and short answers to what agents ask most. P974: the app's version sits at
// the very foot here, small and grey, for support (it's no longer on Account or Settings).

export function AHelp() {
  const app = useApp()
  const native = isNativeApp()
  const { threads } = useThreadList()
  const support = threads.find(isSupport)
  const [panel, setPanel] = useState(null)
  const [open, setOpen] = useState(null)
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
      <p className="ma-cap is-out">Common questions</p>
      <div className="ma-glass ma-list ma-faq ma-rise" style={rise(2)}>
        {FAQ.map(([q, a], i) => (
          <div key={q} className={`ma-faq-i${open === i ? ' is-open' : ''}`}>
            <button type="button" className="ma-row" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
              <span className="ma-grow"><b>{q}</b></span><ChevronDown size={18} className="ma-chev" aria-hidden="true" />
            </button>
            {open === i && <p className="ma-faq-a">{a}</p>}
          </div>
        ))}
      </div>
      <AppAbout style={{ margin: '22px 12px 0', textAlign: 'center', fontSize: 11 }} />
      <GetApp open={panel === 'app'} onClose={close} />
      <ReportBug open={panel === 'bug'} onClose={close} role="Agent" />
    </SubPage>
  )
}
