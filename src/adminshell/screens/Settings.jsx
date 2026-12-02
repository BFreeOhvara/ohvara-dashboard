import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import {
  User, Users, Wallet, History, SlidersHorizontal, LogOut, Mail, UserPlus, ArrowUpRight, Search, ShieldCheck,
  ShieldOff, Lock, Bot, CreditCard, Hand, Smartphone, KeyRound,
} from 'lucide-react'
import { useAdmSettings, useAdmActions, useAdmAgents, useAdmVas, useAdmInvites, useAdmAdmins, useAdmAudit, useAdmDay, useAdmSource } from '../data'
import { useThemePref, previewTheme } from '../../hooks/useTheme'
import { Field, Seg, Chip, PillTabs, Avatar, Empty, Drawer, useNote, useAccount, initials } from '../../template/kit'
import { CountUp } from '../../template/motion'
import '../../template/settings929.css'
import { avatarHue } from '../../template/avatarHue'
import { Dropdown, DField } from '../kit'
import { AddSomeone } from '../AdminFrame'
import { useIsOwner, ROLE_WORD, roleOptions } from '../owner'
import { PayoutBankSection } from '../PayoutBank1004'
import { ap } from '../paths'
import { PhoneInput } from '../../template/PhoneInput'
import { ZONES } from '../words'
import { BookingGap } from './Launch906'
import { BookCheck } from './BookCheck899'
import { WelcomeLoad } from './WelcomeLoad891'
import { AiCallerSettings } from './AiCalls892'
import { StripeBilling } from './Billing933'
import { useCallOpenMin, saveCallOpenMin } from '../../hooks/useCallOpen'
import { AppAbout } from '../../components/native/AppAbout'
import { AppReviewLogins } from './AppReview962'
import { NotifSettings } from '../../components/notifications/NotifSettings'
import { PRICES } from '../../lib/priceBook.js'
import { useNudgeAfter, saveNudgeAfter } from '../../hooks/useUpgradeNudge'

// P849 — admin Settings on the agent page's shape: the profile card and Sign out on the left, one panel whose stretch
// tabs switch sections. Sections: Profile, People & access (everyone with a login, as Users does today), Switches,
// Pay rules, Audit log (append-only, every admin action), Bug reports, Preferences. Sample only: the
// real switches stay on today's /settings page until the backend step, and this page says so.
// P934 (Brayden, Nov 10): the tabs fit one row at 1440 wide. Settings holds only what is set: the working pages (Bug
// reports, Kinward numbers and VA pods (with the P932 hold line), Carrier playbook, Wording to approve, Training,
// Compliance) are their own rail pages
// (screens/Work934.jsx); Lead split and the Call ads switch are gone; there is no Go live card (P950: CC turns live things on with Brayden's yes); Stripe's
// setup checks are their own tab so no section scrolls. Old ?tab= links land where the section went (MOVED).
const TABS = [['profile', 'Profile', User], ['people', 'People', Users], ['pay', 'Pay', Wallet], ['stripe', 'Stripe', CreditCard],
  ['servicing', 'Servicing', Hand], ['ai', 'AI caller', Bot], ['audit', 'Audit log', History], ['review', 'Review', Smartphone], ['prefs', 'Preferences', SlidersHorizontal]]
const MOVED = { bugs: 'bugs', numbers: 'numbers', compliance: 'compliance', hold: 'numbers' } // P936: wording, training, playbook gone
const RENAMED = { switches: 'profile', golive: 'profile', billing: 'stripe', split: 'profile' } // P950: Go live is gone; old links land on Profile
const THEME_NAME = { light: 'Light', dark: 'Dark', system: 'System (follows your device)' }

function FormFoot({ dirty, onDiscard, onSave, label = 'Save changes' }) {
  return (
    <footer className="fx-form-f">
      <button type="button" className="tp-btn ov-ghost" disabled={!dirty} onClick={onDiscard}>Discard</button>
      <button type="button" className="tp-primary fx-accent" disabled={!dirty} onClick={onSave}>{label}</button>
    </footer>
  )
}
const Head = ({ title, sub }) => <header className="fx-form-h"><h2>{title}</h2><p>{sub}</p></header>

// P918: when a booked call's Start call turns on for the VA (minutes before its time). Calls that come in always ring.
function CallOpenSetting() {
  const real = useAdmSource() === 'real'
  const note = useNote()
  const cur = useCallOpenMin(real)
  const [draft, setV] = useState(null) // null = not edited: shows the saved number
  const v = draft ?? String(cur)
  const n = Math.min(60, Math.max(0, Number(v) || 0))
  const save = async () => { try { await saveCallOpenMin(n, real); setV(null); note(real ? 'Start call setting saved' : 'Start call setting saved (sample)') } catch (e) { note(e.message) } }
  return (
    <>
      <Head title="Booked calls" sub="A VA's Start call turns on this many minutes before the booked time and stays on until the call is done or moved. Calls that come in always ring." />
      <div className="fx-form-grid">
        <Field label="Start call opens (minutes before)" hint="0 to 60 · default 5"><input className="tp-num" inputMode="numeric" value={v} onChange={e => setV(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))} /></Field>
      </div>
      <FormFoot dirty={n !== cur} onDiscard={() => setV(null)} onSave={save} />
    </>
  )
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// P1116: after how many booked appointments from their own leads an uploader is asked "Want fresh leads too?".
function UpgradeNudgeSetting() {
  const real = useAdmSource() === 'real'
  const note = useNote()
  const cur = useNudgeAfter(real)
  const [saved, setSaved] = useState(undefined) // what this page last saved (real reads once)
  const now = saved !== undefined ? saved : cur
  const [draft, setV] = useState(null)
  const v = draft ?? (now == null ? '' : String(now))
  const n = v === '' ? null : Math.min(500, Math.max(1, Number(v) || 1))
  const save = async () => {
    try { const r = await saveNudgeAfter(n, real); setSaved(r); setV(null); note(real ? 'Upgrade nudge saved' : 'Upgrade nudge saved (sample)') } catch (e) { note(e.message) }
  }
  return (
    <>
      <Head title="Upgrade nudge" sub="Agents who only upload their own leads see “Want fresh mortgage protection leads too?” on Overview and Leads after this many booked appointments. They can dismiss it; it comes back at most once a month. Empty = off." />
      <div className="fx-form-grid">
        <Field label="Show after (booked appointments)" hint="1 to 500 · default 20 · empty = off"><input className="tp-num" inputMode="numeric" value={v} disabled={now === undefined} onChange={e => setV(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))} /></Field>
      </div>
      <FormFoot dirty={now !== undefined && n !== now} onDiscard={() => setV(null)} onSave={save} />
    </>
  )
}

function ProfileCard({ name, email }) {
  const { data: day } = useAdmDay()
  const owner = useIsOwner()
  const stats = [[day.needs, 'Need you'], [day.payingAgents, 'Paying'], [day.onShift.length, 'On shift']]
  return (
    <aside className="fx-tile fx-prof" aria-label="Your profile">
      <div className={`fx-prof-av av-${avatarHue(name)}`} aria-hidden="true">{initials(name).toUpperCase()}<i className="on" /></div>
      <h2>{name}</h2>
      <p>{owner ? 'Admin · owner' : 'Admin'}</p>
      <span className="fx-prof-mail"><Mail size={13} aria-hidden="true" />{email}</span>
      <ul className="fx-pstats">{stats.map(([n, label]) => <li key={label}><small>{label}</small><b className="tp-num"><CountUp value={n} /></b></li>)}</ul>
      <Link to={ap('overview')} className="fx-pnext"><i aria-hidden="true" /><span className="tp-grow"><small>Overview</small><b>{day.needs} things need you</b><small>Leads, desk, days off, money</small></span><ArrowUpRight size={16} aria-hidden="true" /></Link>
    </aside>
  )
}

// P1017: fix a wrong role without deleting anyone. Agent <-> Fulfillment for any admin; Admin (to or from) for the owner
// only (admin_set_user_role / admin_set_invite_role refuse anyone else). Each change asks first, and is audit-logged.
function RolePick({ value, owner, name, onPick }) {
  const opts = roleOptions(owner).map(o => ({ value: o.key, label: o.label }))
  return <Dropdown className="adm-dd-sm" label={`${name}'s role`} value={value} options={opts} onChange={v => v !== value && onPick(v)} />
}
const ROLE_AFTER = {
  admin: 'They get every page and permission you have, except inviting another admin or changing an admin.',
  agent: 'They get the agent portal. Anything they were doing as Fulfillment is handed back to the team.',
  fulfillment: 'They get the Fulfillment portal. Their open agent work stays where it is until you move it.',
}
function RoleAsk({ ask, onClose, onYes }) {
  if (!ask) return <Drawer open={false} onClose={onClose} title="" />
  const to = ROLE_WORD[ask.to]
  return (
    <Drawer open center onClose={onClose} title={ask.invite ? `Make ${ask.name}'s invite ${to}?` : `Make ${ask.name} ${to === 'Admin' ? 'an Admin' : to === 'Agent' ? 'an Agent' : 'Fulfillment'}?`}
      sub={`${ROLE_WORD[ask.from] || 'Agent'} now`}
      footer={<><button type="button" className="tp-primary fx-accent" onClick={onYes}>Change the role</button><button type="button" className="tp-btn ov-ghost" onClick={onClose}>Keep {ROLE_WORD[ask.from] || 'Agent'}</button></>}>
      <p className="tp-sub">{ask.invite ? `The link they already have makes ${to === 'Admin' ? 'an Admin' : to === 'Agent' ? 'an Agent' : 'a Fulfillment'} account. ` : ''}{ROLE_AFTER[ask.to]} The change is in the audit log.</p>
    </Drawer>
  )
}

function People() {
  const { data: agents } = useAdmAgents()
  const { data: vas } = useAdmVas()
  const { data: invites } = useAdmInvites()
  const { data: admins } = useAdmAdmins()
  const { setAccess, resendInvite, cancelInvite, setRole, setInviteRole } = useAdmActions()
  const note = useNote()
  const owner = useIsOwner()
  const real = useAdmSource() === 'real'
  const [ask, setAsk] = useState(null)
  const yes = () => {
    const to = ROLE_WORD[ask.to]
    if (ask.invite) { setInviteRole(ask.id, ask.to); note(`${ask.name}'s invite is ${to} now`) } else { setRole(ask.id, ask.to); note(`${ask.name} is ${to} now`) }
    setAsk(null)
  }
  const [who, setWho] = useState('agent')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const n = q.trim().toLowerCase()
  const people = who === 'agent' ? agents : who === 'fulfillment' ? vas : []
  const rows = people.filter(p => !n || `${p.name} ${p.email} ${p.phone}`.toLowerCase().includes(n))
  const out = invites.filter(i => (who === 'invites' || i.role === who) && (!n || i.name.toLowerCase().includes(n)))
  return (
    <>
      <Head title="People & access" sub="Everyone with a login. Open someone for their role, access and the rest." />
      <div className="fx-form-row">
        <label className="fx-find adm-find-sm"><Search size={15} aria-hidden="true" /><input aria-label="Find someone" placeholder="Name, email or phone" value={q} onChange={e => setQ(e.target.value)} /></label>
        <span className="tp-grow" />
        <button type="button" className="tp-primary sm fx-accent" onClick={() => setAdding(true)}><UserPlus size={14} />Add someone</button>
      </div>
      <Seg label="Who" value={who} onChange={setWho} options={[{ key: 'agent', label: 'Agents', count: agents.length }, { key: 'fulfillment', label: 'Fulfillment', count: vas.length }, { key: 'admin', label: 'Admins', count: admins.length }, { key: 'invites', label: 'Invites', count: invites.length }]} />
      <ul className="tp-list adm-people">
        {/* P1004: every admin, real or sample. Admins can't change each other here (admin_user_guard); only the owner invites one. */}
        {who === 'admin' && admins.filter(a => !n || `${a.name} ${a.email}`.toLowerCase().includes(n)).map(a => (
          <li key={a.id} className="fx-mrow"><Avatar name={a.name} /><span className="tp-grow"><b>{a.name}</b><small>Admin · {a.email}{a.lastOn ? ` · on ${a.lastOn}` : ''}</small></span><Chip tone={a.owner ? 'teal' : 'mute'}>{a.owner ? 'Owner' : 'Admin'}</Chip>{owner && !a.owner ? <RolePick value="admin" owner name={a.name} onPick={to => setAsk({ id: a.id, name: a.name, from: 'admin', to })} /> : <Lock size={14} aria-hidden="true" />}</li>
        ))}
        {rows.map(p => (
          <li key={p.id} className="fx-mrow">
            <Avatar name={p.name} />
            <span className="tp-grow"><b>{p.name}</b><small>{p.email} · on {p.lastOn}</small></span>
            <Chip tone={p.access ? 'green' : 'mute'}>{p.access ? 'Access on' : 'Access off'}</Chip>
            <RolePick value={who} owner={owner} name={p.name} onPick={to => setAsk({ id: p.id, name: p.name, from: who, to })} />
            <button type="button" className="fx-pillbtn" onClick={() => { setAccess(p.id, !p.access); note(p.access ? `${p.name} can't sign in now` : `${p.name} can sign in again`) }}>{p.access ? <><ShieldOff size={13} />Turn off</> : <><ShieldCheck size={13} />Turn on</>}</button>
            <Link to={ap(who === 'agent' ? 'agents' : 'team', p.id)} className="fx-pillbtn">Open<ArrowUpRight size={13} /></Link>
          </li>
        ))}
        {out.map(i => (
          <li key={i.id} className="fx-mrow"><Mail size={17} aria-hidden="true" /><span className="tp-grow"><b>{i.name}</b><small>Invite · {ROLE_WORD[i.role] || 'Agent'} · {i.to || 'link to copy'} · sent {i.sent}</small></span>
            <button type="button" className="fx-pillbtn" onClick={() => { resendInvite(i.id); if (!real) note('Invite sent again (sample)') }}>{i.via === 'link' ? 'Copy link' : 'Resend'}</button>
            {(owner || i.role !== 'admin') && <RolePick value={i.role || 'agent'} owner={owner} name={i.name} onPick={to => setAsk({ invite: true, id: i.id, name: i.name, from: i.role || 'agent', to })} />}
            <button type="button" className="fx-pillbtn" onClick={() => { cancelInvite(i.id); note('Invite cancelled') }}>Cancel</button>
          </li>
        ))}
        {who === 'admin' && <li className="tp-sub">{owner ? 'Add an admin with Add someone, or change someone’s role here. Admins get every page and permission you have, except inviting or changing an admin.' : 'Only the owner can make or change an admin.'} Admins can’t turn each other off here.</li>}
        {who !== 'admin' && rows.length === 0 && out.length === 0 && <li><Empty title="No one" sub="Nobody matches that." /></li>}
      </ul>
      <AddSomeone open={adding} onClose={() => setAdding(false)} />
      <RoleAsk ask={ask} onClose={() => setAsk(null)} onYes={yes} />
    </>
  )
}

function PayRules() {
  const { data: s } = useAdmSettings()
  const { savePayRules, saveBilling } = useAdmActions()
  const note = useNote()
  const [d, setD] = useState(s.payRules)
  const [b, setB] = useState(s.billing)
  const bnum = (k, lo, hi) => e => setB({ ...b, [k]: Math.min(hi, Math.max(lo, Number(e.target.value.replace(/[^0-9]/g, '')) || lo)) })
  const bsame = ['maxDaily', 'chargeHour', 'retryHour'].every(k => b[k] === s.billing[k])
  const num = k => e => setD({ ...d, [k]: Math.max(0, Number(e.target.value.replace(/[^0-9.]/g, '')) || 0) })
  return (
    <>
      {/* P934: two columns so the section never scrolls: VA pay on the left, lead billing on the right. */}
      <div className="adm-set-two"><div>
      <Head title="Pay rules" sub="VAs are paid by the hour on their scheduled shifts, minus days off. Paid every Monday." />
      <div className="fx-form-grid">
        <Field label="Hourly rate ($)" hint="Overtime past 40 hours a week at 1.5×"><input className="tp-money" inputMode="decimal" value={d.hourly} onChange={num('hourly')} /></Field>
      </div>
      <FormFoot dirty={!same(d, s.payRules)} onDiscard={() => setD(s.payRules)} onSave={() => { savePayRules(d); note('Pay rules saved (sample)') }} />
      <CallOpenSetting />
      </div><div>
      {/* P909: lead billing. Lead spend is charged each night for the next day; a decline turns the next day's ads off. */}
      <Head title="Lead billing" sub={`Each evening agents' cards are charged the next day's lead spend plus the booking desk (${Math.round(PRICES.leadFee * 100)}%). A decline keeps the next day's ads off and retries in the morning.`} />
      <div className="fx-form-grid">
        <Field label="Max daily lead spend ($)" hint="Per agent. Raise one agent on Revenue › Agent billing"><input className="tp-money" inputMode="numeric" value={b.maxDaily} onChange={bnum('maxDaily', 50, 1000)} /></Field>
        <Field label="Nightly charge (hour, Central)" hint={`24-hour clock · ${b.chargeHour > 12 ? b.chargeHour - 12 : b.chargeHour} ${b.chargeHour >= 12 ? 'PM' : 'AM'}`}><input className="tp-num" inputMode="numeric" value={b.chargeHour} onChange={bnum('chargeHour', 12, 23)} /></Field>
        <Field label="Morning retry (hour, Central)" hint={`${b.retryHour} AM`}><input className="tp-num" inputMode="numeric" value={b.retryHour} onChange={bnum('retryHour', 5, 11)} /></Field>
      </div>
      <FormFoot dirty={!bsame} onDiscard={() => setB(s.billing)} onSave={() => { saveBilling(b); note('Lead billing saved (sample)') }} />
      <UpgradeNudgeSetting />
      </div></div>
    </>
  )
}

function Audit() {
  const { data: rows } = useAdmAudit()
  const [q, setQ] = useState('')
  const n = q.trim().toLowerCase()
  const list = rows.filter(r => !n || `${r.what} ${r.target} ${r.who}`.toLowerCase().includes(n))
  return (
    <>
      <Head title="Audit log" sub="Every admin action, newest first. Append-only: nobody can change or remove a row." />
      <div className="fx-form-row"><label className="fx-find adm-find-sm"><Search size={15} aria-hidden="true" /><input aria-label="Search the log" placeholder="Search actions or people" value={q} onChange={e => setQ(e.target.value)} /></label><span className="tp-grow" /><Chip tone="mute">{rows.length} rows</Chip></div>
      <ol className="adm-audit">{list.map(r => <li key={r.id}><small className="tp-num">{r.at}</small><span className="tp-grow"><b>{r.what}</b><small>{r.target}</small></span><small>{r.who}</small></li>)}</ol>
    </>
  )
}

function Prefs() {
  const { data: s } = useAdmSettings()
  const { setTz } = useAdmActions()
  const [saved, saveTheme] = useThemePref()
  const note = useNote()
  const [look, setLook] = useState(saved)
  const savedRef = useRef(saved)
  useEffect(() => { savedRef.current = saved }, [saved])
  useEffect(() => () => previewTheme(savedRef.current), [])
  const pickLook = v => { setLook(v); previewTheme(v) }
  return (
    <>
      <Head title="Preferences" sub="Theme, your time zone, and what also comes to your phone or email." />
      <div className="adm-set-two"><div>
      <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Theme</b><p className="tp-sub">{THEME_NAME[look]}</p></div><Seg label="Theme" value={look} onChange={pickLook} options={[{ key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }, { key: 'system', label: 'System' }]} /></div>
      {look !== saved && <div className="fx-form-row"><span className="tp-grow" /><button type="button" className="tp-btn ov-ghost" onClick={() => pickLook(saved)}>Discard</button><button type="button" className="tp-primary fx-accent" onClick={() => { saveTheme(look); note(`${THEME_NAME[look]} theme saved`) }}>Save theme</button></div>}
      <DField label="Time zone" hint="The clock beside the page title and every time on the admin side."><Dropdown label="Time zone" value={s.tz} onChange={tz => { setTz(tz); note('Time zone saved') }} options={ZONES.map(([v, l, x]) => ({ value: v, label: `${l} time`, sub: x }))} /></DField>
      </div><div>
      <h3 className="lc-h">Notifications</h3>
      <p className="tp-sub">Everything shows in the bell. Switch one off to stop its phone alert; the urgent ones are always on.</p>
      <NotifSettings role="admin" />
      </div></div>
    </>
  )
}

export default function Settings() {
  const { data: s } = useAdmSettings()
  const owner = useIsOwner()
  const { saveSettings } = useAdmActions()
  const account = useAccount()
  const note = useNote()
  const [sp, setSp] = useSearchParams()
  const asked = sp.get('tab')
  const raw = RENAMED[asked] || asked
  const tab = TABS.some(t => t[0] === raw) ? raw : 'profile'
  const setTab = t => setSp(t === 'profile' ? {} : { tab: t }, { replace: true })
  const [p, setP] = useState(s.profile)
  const name = account.live ? account.name : s.profile.name
  const signOut = () => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))
  const [panel, setPanel] = useState(null)
  const DeleteDialog = account.DeleteDialog
  if (MOVED[asked]) return <Navigate to={ap(MOVED[asked])} replace />
  return (
    <div className="tp-page fx-set adm-settings">
      <div className="fx-set-side">
        <ProfileCard name={name} email={s.profile.email} />
        <button type="button" className="fx-tile fx-signout" onClick={signOut}><LogOut size={16} aria-hidden="true" />Sign out</button>
        <AppAbout />
      </div>
      <section className="fx-tile fx-panel" aria-label="Settings">
        <PillTabs label="Settings sections" className="fx-ptabs adm-settabs" itemClass="fx-ptab" value={tab} onChange={setTab} items={TABS.map(([key, label, icon]) => ({ key, label, icon }))} />
        <div className="fx-form" key={tab} role="tabpanel" aria-label={TABS.find(t => t[0] === tab)[1]}>
          {tab === 'profile' && <>
            {/* P1004: two columns so Profile never scrolls: you on the left; your payout bank, owner payouts (off) and
                your own two-step sign-in (the shared Settings page) on the right. */}
            <div className="adm-set-two"><div>
            <Head title="Profile" sub="How agents, VAs and the other admins see you on messages." />
            <div className="fx-form-grid adm-prof-grid">
              <Field label="Full name"><input value={p.name} onChange={e => setP({ ...p, name: e.target.value })} /></Field>
              <Field label="Email"><input type="email" value={p.email} onChange={e => setP({ ...p, email: e.target.value })} /></Field>
              <Field label="Phone"><PhoneInput value={p.phone} onChange={(d, e164, shown) => setP({ ...p, phone: shown })} /></Field>
              <Field label="Role" hint={owner ? 'Only you can invite another admin' : 'Only the owner invites admins'}><input value={owner ? 'Admin · owner' : 'Admin'} readOnly /></Field>
            </div>
            <Field label="Live Room link" hint="The one shared meeting room for the company"><input value={s.liveRoom} onChange={e => saveSettings({ liveRoom: e.target.value })} /></Field>
            </div><div>
            <Head title="Payouts and sign-in" sub="Yours alone. Nobody else sees or changes these." />
            <PayoutBankSection />
            <div className="fx-mrow adm-bank-row adm-bank-key"><KeyRound size={17} aria-hidden="true" /><span className="tp-grow"><b>Password and two-step sign-in</b><small>Change your password or turn on two-step sign-in.</small></span><Link to="/settings#security" className="fx-pillbtn">Open<ArrowUpRight size={13} /></Link></div>
            </div></div>
            <div className="fx-form-row"><span className="tp-grow" /><button type="button" className="tp-btn ov-ghost" onClick={() => (DeleteDialog ? setPanel('delete') : note('Admin accounts are removed by another admin'))}>Delete my account</button></div>
            <FormFoot dirty={!same(p, s.profile)} onDiscard={() => setP(s.profile)} onSave={() => { saveSettings({ profile: p }); note('Profile saved') }} />
          </>}
          {tab === 'people' && <People />}
          {tab === 'pay' && <PayRules />}
          {tab === 'stripe' && <StripeBilling />}
          {tab === 'servicing' && <>
            <Head title="Servicing" sub="How clients are kept on the books, for every agent and VA." />
            <BookingGap />
            <div className="adm-set-two"><BookCheck /><WelcomeLoad /></div>
          </>}
          {tab === 'ai' && <AiCallerSettings />}
          {tab === 'audit' && <Audit />}
          {tab === 'review' && <AppReviewLogins />}
          {tab === 'prefs' && <Prefs />}
        </div>
      </section>
      {panel === 'delete' && DeleteDialog && <DeleteDialog onClose={() => setPanel(null)} />}
    </div>
  )
}
