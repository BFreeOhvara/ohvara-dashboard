import { useState } from 'react'
import { Bug, Mail, Search, Copy, UserPlus, History } from 'lucide-react'
import { useAdmActions, useAdmSettings, useAdmSource } from '../data'
import { inviteToError, useIsOwner, ROLE_WORD, roleOptions } from '../owner'
import { useNote } from '../../template/kit'
import { ReportBug } from '../../template/ReportBug'
import { SUPPORT_EMAIL } from '../../components/auth/authUtils'
import { TheyTellUs } from '../../components/shared/TheyTellUs'
import { useApp, SubPage, BottomSheet, Row } from '../../template/m/AppKit'
import FitTabs from '../../template/m/FitTabs'

// P1002 — Help and support and Add a VA on the admin phone (the desktop's Help drawer and "Add a VA" drawer in
// AdminFrame.jsx, same words and the same invite action). Help: Report a bug (the one pop-up all three portals share),
// Bug reports, the support mailbox, Search anything, the audit log (P1008).
const Sym = ({ tone, Icon }) => <span className={`ma-sym is-${tone}`}><Icon size={16} aria-hidden="true" /></span>

export function AHelpAdm() {
  const app = useApp()
  const [bug, setBug] = useState(false)
  return (
    <SubPage title="Help and support" line="Where things live on the admin side." big>
      <div className="ma-glass ma-list ma-rise">
        <Row onClick={() => setBug(true)} lead={<Sym tone="coral" Icon={Bug} />} title="Report a bug" sub="Something broken in the admin side" />
        <Row onClick={() => app.openSub('bugs')} lead={<Sym tone="butter" Icon={Bug} />} title="Bug reports" sub="What agents, VAs and admins sent from Help and support" />
        <a href={`mailto:${SUPPORT_EMAIL}`} className="ma-row"><Sym tone="sky" Icon={Mail} /><span className="ma-grow"><b>Support mailbox</b><small>{SUPPORT_EMAIL}</small></span></a>
        <Row onClick={() => app.openSub('search')} lead={<Sym tone="stone" Icon={Search} />} title="Search anything" sub="Agents, VAs, leads and clients" />
        <Row onClick={() => app.openSub('audit')} lead={<Sym tone="sage" Icon={History} />} title="Audit log" sub="Every admin action, newest first" />
      </div>
      <ReportBug open={bug} onClose={() => setBug(false)} role="Admin" />
    </SubPage>
  )
}

// Add someone: an agent, a Fulfillment person or (the owner only, P1004) an admin, by email, by text, or a link to copy.
// P1129: `role` opens it for one role (Team › Add a VA is a VA invite only), titled for it, with no role switch.
const ROLE_TITLE = { agent: 'Invite an agent', fulfillment: 'Invite a VA', admin: 'Invite an admin' }
export function AddVaSheet({ open, onClose, role: fixed = null }) {
  const { invite } = useAdmActions()
  const { data: settings } = useAdmSettings()
  const note = useNote()
  const owner = useIsOwner()
  const real = useAdmSource() === 'real'
  const [role, setRole] = useState('fulfillment')
  const want = fixed || role
  const r = want === 'admin' && !owner ? 'fulfillment' : want
  const [via, setVia] = useState('email')
  const [name, setName] = useState('')
  const [to, setTo] = useState('')
  const textOff = !settings.switches?.invite_sms_live
  const toErr = inviteToError(via, to)
  const ready = name.trim().length > 1 && (via === 'link' || (to.trim().length > 4 && !toErr))
  const send = () => {
    invite({ name: name.trim(), role: r, via, to: via === 'link' ? 'Link copied' : to.trim() })
    if (real) { if (via !== 'link') note(`Sending ${name.trim()}'s ${ROLE_WORD[r].toLowerCase()} invite…`) } else note(via === 'link' ? `Invite link for ${name.trim()} copied (sample)` : `Invite sent to ${name.trim()} (sample: nothing was sent)`)
    setName(''); setTo(''); onClose()
  }
  return (
    <BottomSheet open={open} onClose={onClose} label={fixed ? ROLE_TITLE[r] : 'Add someone'} tall>
      <p className="ma-sheet-t">{fixed ? ROLE_TITLE[r] : 'Add someone'}</p>
      <p className="ma-sheet-s">They get a link to set a password and {r === 'agent' ? 'make their account.' : `land on the ${r === 'admin' ? 'admin' : 'Fulfillment'} side.`}</p>
      {r === 'agent' && <TheyTellUs real={real} className="ma-sheet-s" />}
      {!fixed && <><p className="ma-cap is-out">Role</p>
      <FitTabs className="ma-seg am-seg" role="radiogroup" label="Role" value={r} onChange={setRole} items={roleOptions(owner).map(({ key, label }) => ({ key, label, className: 'is-sky' }))} /></>}
      <label className="va-field"><span>Full name</span><input value={name} onChange={e => setName(e.target.value)} placeholder="First and last name" autoComplete="off" /></label>
      <p className="ma-cap is-out">Send it by</p>
      <FitTabs className="ma-seg am-seg" role="radiogroup" label="Send by" value={via} onChange={setVia} items={[['email', 'Email'], ['text', 'Text'], ['link', 'Copy a link']].map(([key, label]) => ({ key, label, className: 'is-sky' }))} />
      {via === 'text' && textOff && <p className="ma-hint">Invite by text is off in Settings, so this would go as a link to copy.</p>}
      {via !== 'link' && (
        <label className="va-field"><span>{via === 'email' ? 'Email' : 'Mobile number'}</span>
          <input type={via === 'email' ? 'email' : 'tel'} value={to} onChange={e => setTo(e.target.value)} placeholder={via === 'email' ? 'name@example.com' : '(555) 555-0100'} /></label>
      )}
      {via !== 'link' && toErr && <p className="ma-hint" role="alert" style={{ color: 'var(--sh-coral)' }}>{toErr}</p>}
      <button type="button" className="ma-btn is-solid is-tall ma-press am-wide" disabled={!ready} onClick={send}>{via === 'link' ? <Copy size={18} aria-hidden="true" /> : <UserPlus size={18} aria-hidden="true" />}{via === 'link' ? 'Copy the link' : 'Send invite'}</button>
      <p className="ma-hint">{r === 'admin' ? 'An admin can do everything you can, except invite another admin.' : 'The link works once and lasts 7 days.'}</p>
    </BottomSheet>
  )
}
