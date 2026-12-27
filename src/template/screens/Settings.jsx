import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { User, Bell, Radio, CreditCard, SunMoon, Mail, LogOut, Trash2, ChevronRight, KeyRound, BadgeCheck, Rocket, ShieldCheck, X } from 'lucide-react'
import { CarrierSelect } from '../CarrierSelect'
import { SetupProgress } from '../SetupProgress'
import { useLaunchView } from '../launchView'
import { useSampleSettings, useSampleActions, useSampleBilling, useSampleClients, useSampleLeads, useSampleOverview, useDataSource } from '../data'
import { useThemePref, previewTheme } from '../../hooks/useTheme'
import { Drawer, Field, Seg, Switch, PillTabs, useNote, useAccount, initials } from '../kit'
import { TimeZoneSelect } from '../Clock'
import { CountUp, usd } from '../motion'
import { paths } from '../paths'
import { dailyTotal, rangeWords, planOf } from '../spendPlan'
import { label as productsLabel } from '../../lib/products.js'
import { pickedOf } from '../productsView'
import { BookedMeter } from '../PlanBuilder'
import { useLiveSwitch } from '../liveSwitch'
import { useMyTeam } from '../useMyTeam'
import { useCampaign } from '../useCampaign1166'
import { avatarHue } from '../avatarHue'
import { useRoleWord } from '../tier1169'
import '../settings929.css'
import { HoursEditor } from '../Hours'
import { LicenceCard } from '../Licence'
import { NotYet } from '../NotYet1278'
import { PaymentIntakeCard } from '../PaymentIntake'
import { DeedstonePhone } from '../DeedstonePhone'
import { KinwardLineCard, TeamCard } from '../Team1120'
import { StartTeamCard, TeamPaysCard } from '../Agency1131'
import { TeamChoice } from '../TeamCards1232'
import { useProducts } from '../useProducts'
import { hoursLine } from '../liveTransfers1220'
import { AppAbout } from '../../components/native/AppAbout'
import { NotifSettings } from '../../components/notifications/NotifSettings'
import { CheckInTime } from '../TrackerAsks1233'
import { useTrackerAsks } from '../useTrackerAsks1233'
import { Pair } from '../Pair1181' // P1181: equal side-by-side buttons

// P929: Settings back to the pre-P924 layout (profile card on the left, tabs on the right). Notifications is only the
// switches; the carrier-email forwarding address that sat under it has its own Email tab, so no section is long.
const TABS = [['profile', 'Profile', User], ['setup', 'Your setup', Rocket], ['licence', 'Licence', BadgeCheck], ['alerts', 'Notifications', Bell], ['calls', 'Booking hours', Radio], ['email', 'Carrier emails', Mail], ['billing', 'Billing', CreditCard], ['look', 'Appearance', SunMoon]]
const NEEDS = ['ringing', 'showed']
const PRIVACY_URL = 'https://ohvara.com/privacy'
const THEME_NAME = { light: 'Light', dark: 'Dark', system: 'System (follows your device)' }

// Discard / Save under every section. Save is off until something changed.
function FormFoot({ dirty, onDiscard, onSave, saveLabel = 'Save changes' }) {
  return (
    <footer className="fx-form-f">
      <Pair>
        <button type="button" className="tp-btn ov-ghost" disabled={!dirty} onClick={onDiscard}>Discard</button>
        <button type="button" className="tp-primary fx-accent" disabled={!dirty} onClick={onSave}>{saveLabel}</button>
      </Pair>
    </footer>
  )
}

function Head({ title, sub }) {
  return <header className="fx-form-h"><h2>{title}</h2><p>{sub}</p></header>
}

// Left: who you are, this week's budget and how many it has booked, three numbers, what's next.
// P1169: the avatar takes the person's saved colour (the same in the nav, the menu and everywhere else); the role says
// Team Leader / Agency owner when they run a team; the Lead spend card only with Fresh leads (a Dialer + Text agent
// sees their week instead, never "$0 a day").
function ProfileCard({ profile }) {
  const account = useAccount()
  const role = useRoleWord()
  const cmp = useCampaign()
  const { data: billing } = useSampleBilling()
  const duty = useLiveSwitch().on
  const { data: clients } = useSampleClients()
  const { data: leads } = useSampleLeads()
  const { data: ov } = useSampleOverview()
  const wk = billing.expected.appts.booked
  const money = usd()
  const next = ov.nextAppt || ov.upNext[0]
  const stats = [[clients.length, 'Clients'], [leads.filter(l => NEEDS.includes(l.stage)).length, 'Need you'], [leads.filter(l => l.stage === 'booked').length, 'Booked']]
  return (
    <aside className="fx-tile fx-prof" aria-label="Your profile">
      <div className={`fx-prof-av av-${avatarHue(profile.name, account?.id)}`} aria-hidden="true" data-prof-av>{initials(profile.name).toUpperCase()}<i className={duty ? 'on' : ''} /></div>
      <h2>{profile.name}</h2>
      <p data-role-line>{role}{cmp.fresh ? ` · ${duty ? 'Taking live transfers' : 'Not taking live transfers'}` : ''}</p>
      <span className="fx-prof-mail"><Mail size={13} aria-hidden="true" />{profile.email}</span>
      {cmp.fresh ? (
        <div className="fx-usage is-teal" data-usage="fresh">
          <div className="tp-row tp-between"><b>Lead spend {money(dailyTotal(billing.spend))} a day</b><b className="fx-usage-n"><CountUp value={billing.booked} /></b></div>
          <BookedMeter booked={billing.booked} range={wk} />
          <small><b>{billing.booked}</b> booked this week · about {rangeWords(wk)} expected · servicing {billing.servicing.status}</small>
        </div>
      ) : cmp.dialer ? (
        <div className="fx-usage is-teal" data-usage="dialer">
          <div className="tp-row tp-between"><b>Dialer + Text this week</b><b className="fx-usage-n"><CountUp value={cmp.now.booked} /></b></div>
          <small><b>{cmp.now.texts.toLocaleString('en-US')}</b> texts · <b>{cmp.now.dials.toLocaleString('en-US')}</b> calls · <b>{cmp.now.hot}</b> hot leads · <b>{cmp.now.booked}</b> booked · {cmp.now.hours} of {cmp.now.included} Dialer hours</small>
        </div>
      ) : null}
      <ul className="fx-pstats">{stats.map(([n, label]) => <li key={label}><small>{label}</small><b className="tp-num"><CountUp value={n} /></b></li>)}</ul>
      {next && (
        <Link to={paths.calendar()} className="fx-pnext">
          <i aria-hidden="true" />
          <span className="tp-grow"><small>Next up</small><b>{next.label} with {next.who}</b><small>{next.day} · {next.time}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      )}
    </aside>
  )
}

// Settings, Solvik-style: the profile card on the left, one panel on the right whose pill tabs switch sections (P929:
// back from P924's side list).
// Each section is a short form with Discard / Save. Sign out and delete keep their real code.
export default function Settings() {
  const { data: s } = useSampleSettings()
  const { data: billing } = useSampleBilling()
  const { saveSettings, saveWeek, changePassword: pwChange, sendPasswordReset } = useSampleActions()
  const [saved, saveTheme] = useThemePref()
  const note = useNote()
  const account = useAccount()
  // P916: ?tab=calls opens Booking hours.
  const loc = useLocation()
  // P955: Your setup (the Leads setup steps) only with Leads.
  // P1107: Carrier emails only with a plan that includes servicing (they feed the servicing checks).
  const { has, serve, picked } = useProducts()
  const tabs = TABS.filter(([k]) => (k !== 'setup' || has('leads')) && (k !== 'email' || serve))
  const [tab, setTab] = useState(() => { const t = new URLSearchParams(loc.search).get('tab'); return tabs.some(([k]) => k === t) ? t : 'profile' })
  // P1171: ?open=password (search's Change password) opens it; a new ?tab= / ?open= while Settings is open lands too.
  const askedOpen = () => (new URLSearchParams(loc.search).get('open') === 'password' ? 'password' : null)
  const [panel, setPanel] = useState(askedOpen)
  const [seenQ, setSeenQ] = useState(loc.search)
  if (seenQ !== loc.search) {
    setSeenQ(loc.search)
    const t = new URLSearchParams(loc.search).get('tab')
    if (tabs.some(([k]) => k === t)) setTab(t)
    if (askedOpen()) setPanel('password')
  }
  // P1118: on real data the profile saves (save_my_profile), the sign-in email stays as it is (it's the login), and the
  // password changes for real (current one checked first).
  const real = useDataSource() === 'real'
  const { data: myTeam } = useMyTeam()
  const [pw, setPw] = useState({ current: '', next: '', busy: false })
  const changePassword = async () => {
    if (!real) { note.bad('Password changes are not open yet'); setPanel(null); return }
    setPw(x => ({ ...x, busy: true }))
    const r = await pwChange(pw.current, pw.next)
    setPw(x => (r.ok ? { current: '', next: '', busy: false } : { ...x, busy: false }))
    note(r.text)
    if (r.ok) setPanel(null)
  }
  const sendReset = async () => {
    if (!real) { note('A reset link would be sent here'); return }
    note(await sendPasswordReset())
  }

  // Saved values and the drafts the forms edit
  const [profile, setProfile] = useState(s.profile)
  const [pDraft, setPDraft] = useState(s.profile)
  // P1002: the carriers the agent writes with (the phone's editor): what they saved, else the carriers their clients are with.
  const { data: clientRows } = useSampleClients()
  const carriersSaved = Array.isArray(s.profile?.carriers) ? s.profile.carriers : [...new Set(clientRows.map(c => c.carrier_name).filter(Boolean))].sort()
  const [cs, setCs] = useState(carriersSaved)
  const [tz, setTz] = useState(s.timeZone)
  const [cDraft, setCDraft] = useState({ week: s.week })
  const [bill, setBill] = useState({ email: s.profile.email, receipts: true })
  const [bDraft, setBDraft] = useState(bill)
  const [look, setLook] = useState(saved)
  // P844: a theme choice shows at once as a preview; Save keeps it, Discard, another tab or leaving puts the saved one back.
  const savedRef = useRef(saved)
  useEffect(() => { savedRef.current = saved }, [saved])
  const pickLook = v => { setLook(v); previewTheme(v) }
  const backToSaved = () => { setLook(savedRef.current); previewTheme(savedRef.current) }
  useEffect(() => { if (tab !== 'look') backToSaved() }, [tab])
  useEffect(() => () => previewTheme(savedRef.current), [])

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const callsSaved = { week: s.week }
  const signOut = () => (account.live ? account.signOut() : note('Sign out works once you sign in for real'))
  const DeleteDialog = account.DeleteDialog
  const money = usd()
  const setupView = useLaunchView()

  return (
    <div className="tp-page fx-set">
      {/* P843: Sign out is its own small box under the profile card (same real sign-out as before) */}
      <div className="fx-set-side">
        <ProfileCard profile={profile} />
        <button type="button" className="fx-tile fx-signout" onClick={signOut}><LogOut size={16} aria-hidden="true" />Sign out</button>
        <AppAbout />
      </div>

      <section className="fx-tile fx-panel" aria-label="Settings">
        <PillTabs label="Settings sections" className="fx-ptabs" itemClass="fx-ptab" value={tab} onChange={setTab} items={tabs.map(([key, label, icon]) => ({ key, label, icon }))} />

        <div className="fx-form" key={tab} role="tabpanel" aria-label={TABS.find(t => t[0] === tab)[1]}>
          {tab === 'setup' && <>
            <Head title="Your setup" sub="The same steps our team sees on your setup ticket, from sign-up to your first leads." />
            {setupView ? <SetupProgress view={setupView} /> : <p className="tp-sub">Your setup steps show here once you’ve signed up.</p>}
          </>}
          {tab === 'profile' && <>
            <Head title="Profile" sub="How you show up to the team and on everything we send for you." />
            <div className="fx-form-grid">
              <Field label="Full name"><input value={pDraft.name} onChange={e => setPDraft({ ...pDraft, name: e.target.value })} /></Field>
              <Field label="Email" hint={real ? 'This is how you sign in. Message Ohvara support to change it' : undefined}><input type="email" value={pDraft.email} readOnly={real} onChange={e => setPDraft({ ...pDraft, email: e.target.value })} /></Field>
              {/* P1220: the plan name only with Fresh leads; otherwise what they have, as on the phone */}
              <Field label="What you pay for" hint={has('leads') ? 'Change your lead spend on the Billing page' : 'See it on the Billing page'}><input value={has('leads') ? pDraft.plan : productsLabel(picked)} readOnly /></Field>
              <Field label="Time zone" hint="The clock on your Overview uses it"><TimeZoneSelect value={tz} onChange={setTz} /></Field>
            </div>
            <div className="fx-form-grid">
              <Field label="Carriers you write with" hint="Our team uses them when they set up or save a policy">
                <div className="fx-carriers">
                  {cs.map(c => <span key={c} className="fx-carrier"><b>{c}</b><button type="button" aria-label={`Remove ${c}`} onClick={() => setCs(cs.filter(x => x !== c))}><X size={13} aria-hidden="true" /></button></span>)}
                  {!cs.length && <span className="tp-sub">No carriers yet.</span>}
                </div>
                <CarrierSelect label="Add a carrier" value="" onChange={v => { if (v && !cs.includes(v)) setCs([...cs, v].sort()) }} />
              </Field>
            </div>
            {/* P1142: the cell lives only here (Change asks for a new code). Live transfers and the Dialer ring it. */}
            <DeedstonePhone team={!!myTeam?.team} />
            <NotYet />
            <div className="fx-form-row">
              <button type="button" className="tp-btn ov-ghost" onClick={() => setPanel('password')}><KeyRound size={15} />Change password</button>
              <a className="tp-btn ov-ghost" href={PRIVACY_URL} target="_blank" rel="noreferrer"><ShieldCheck size={15} />Privacy policy</a>
              <span className="tp-grow" />
              <button type="button" className="tp-btn ov-ghost tp-danger" onClick={() => (DeleteDialog ? setPanel('delete') : note('Delete my account works once you sign in for real'))}><Trash2 size={15} />Delete my account</button>
            </div>
            <FormFoot dirty={!same(pDraft, profile) || tz !== s.timeZone || !same(cs, carriersSaved)} onDiscard={() => { setPDraft(profile); setTz(s.timeZone); setCs(carriersSaved) }} onSave={() => {
              setProfile(pDraft)
              if (tz !== s.timeZone) saveSettings({ timeZone: tz })
              // P1118: real = one save for name, phone and carriers; the sample keeps carriers as before.
              if (real) { if (!same(pDraft, profile) || !same(cs, carriersSaved)) saveSettings({ profile: { name: pDraft.name, phone: pDraft.phone, carriers: cs } }) }
              else if (!same(cs, carriersSaved)) saveSettings({ profile: { ...(s.profile || {}), carriers: cs } })
              note('Profile saved')
            }} />
          </>}

          {tab === 'licence' && <LicenceCard />}

          {tab === 'alerts' && <>
            <Head title="Notifications" sub="Everything shows in the bell. Switch one off to stop its phone alert; the urgent ones are always on." />
            <AgentAlerts />
          </>}

          {tab === 'email' && <>
            <Head title="Connect carrier emails" sub="Your carriers’ policy notices come to Ohvara, so a missed payment becomes a save call for the team before you’ve opened your inbox." />
            <PaymentIntakeCard />
          </>}

          {tab === 'calls' && <>
            <Head title="Booking hours" sub={hoursLine(has('leads'))} />
            {/* P1126: hours are for booking only; live transfers follow the switch (rail / phone Home). */}
            <HoursEditor week={cDraft.week} onChange={week => setCDraft({ ...cDraft, week })} tz={s.timeZone} />
            {/* P1120: a team agent's own Kinward number (calls back ring their phone; where missed calls go). */}
            <KinwardLineCard />
            <FormFoot dirty={!same(cDraft, callsSaved)} onDiscard={() => setCDraft(callsSaved)} onSave={() => {
              saveWeek(cDraft.week)
              note('Booking hours saved. Clashes with booked appointments show on Calendar')
            }} />
          </>}

          {tab === 'billing' && <>
            <Head title="Billing" sub="What you pay for and where receipts go. Change your lead spend on the Billing page." />
            {real && <TeamCard />}
            <TeamPaysCard />
            <StartTeamCard />
            <TeamChoice />
            <div className="fx-billsum">
              <div><small>Lead spend a day</small><b className="tp-money">{money(dailyTotal(billing.spend))}</b></div>
              <div><small>Membership</small><b>{has('leads') ? planOf(billing).label : productsLabel(pickedOf(billing))}</b></div>
              <div><small>Next bill</small><b>{billing.nextBill}</b></div>
            </div>
            <div className="fx-form-grid">
              <Field label="Receipts go to" hint={real ? 'Your sign-in email. Every charge is listed on the Billing page' : undefined}><input type="email" value={bDraft.email} readOnly={real} onChange={e => setBDraft({ ...bDraft, email: e.target.value })} /></Field>
            </div>
            {/* P1118: no receipt setting on the server yet, so on real data the switch and Save aren't shown. */}
            {!real && <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Email me each receipt</b><p className="tp-sub">Sent the day you're charged</p></div><Switch on={bDraft.receipts} label="Email me each receipt" onChange={v => setBDraft({ ...bDraft, receipts: v })} /></div>}
            <Link to={paths.billing()} className="tp-btn ov-ghost fx-self"><CreditCard size={15} />Open Billing</Link>
            {!real && <FormFoot dirty={!same(bDraft, bill)} onDiscard={() => setBDraft(bill)} onSave={() => { setBill(bDraft); note('Billing settings saved') }} />}
          </>}

          {tab === 'look' && <>
            <Head title="Appearance" sub="Light, dark, or match your device. Try one and it shows right away. Save keeps it." />
            <div className="fx-form-row fx-form-sw"><div className="tp-grow"><b>Theme</b><p className="tp-sub">{THEME_NAME[look]}</p></div><Seg label="Theme" value={look} onChange={pickLook} options={[{ key: 'light', label: 'Light' }, { key: 'dark', label: 'Dark' }, { key: 'system', label: 'System' }]} /></div>
            <FormFoot dirty={look !== saved} onDiscard={backToSaved} onSave={() => { saveTheme(look); note(look === 'system' ? 'Theme follows your device' : `${THEME_NAME[look]} mode on`) }} />
          </>}
        </div>
      </section>

      <Drawer open={panel === 'password'} onClose={() => setPanel(null)} title="Change password" footer={<button type="button" className="tp-primary fx-accent" disabled={pw.busy || (real && (!pw.current || !pw.next))} onClick={changePassword}>{real ? 'Change password' : 'Continue'}</button>}>
        <Field label="Current password"><input type="password" autoComplete="current-password" value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })} /></Field>
        <Field label="New password" hint={real ? 'At least 8 characters' : undefined}><input type="password" autoComplete="new-password" value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })} /></Field>
        <button type="button" className="tp-link" onClick={sendReset}>Forgot password?</button>
      </Drawer>
      {panel === 'delete' && DeleteDialog && <DeleteDialog onClose={() => setPanel(null)} />}
    </div>
  )
}

// P1233: a Team Leader also sets when the daily alert about their people comes.
function AgentAlerts() {
  const lead = useTrackerAsks().on
  return <><NotifSettings role="agent" lead={lead} /><CheckInTime /></>
}
