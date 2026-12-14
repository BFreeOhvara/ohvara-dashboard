import { useState } from 'react'
import { Users, UserPlus, Building2, RotateCcw } from 'lucide-react'
import { Chip, useNote } from './kit'
import { useDataSource } from './data'
import { useMyTeam } from './useMyTeam'
import { useAgency } from './useAgency'
import { TEAM } from '../hooks/teamReal'
import { ourTeam, teamSavings } from '../lib/team1120'
import { TEAM_PRICES, BOOK } from '../lib/priceBook'
import { DIALER_DEFAULTS } from '../lib/dialer'
import { AGENCY_PRICES, START_REFUSAL, money as cMoney } from '../lib/agency1131.js'
import { StartDrawer } from './Agency1131'
import { Pair } from './Pair1181'
import './bill1181.css'

// P1180 — the grayed Team banner (Billing, desktop and phone) for an agent on no team.
const REQ_WORDS = 'Request sent, we’ll reach out to get you contracted'

// The grayed Team banner's words and buttons for an agent on no team (solo, or a team they owned that's off): ask to join
// our team (P1155's request, admins get it, P1165), or start their own (the P1131 agency, $299 a month).
// `canPay` is false in the phone app (no payments there, P775): Start your own team is hidden.
export function useTeamJoin({ canPay = true } = {}) {
  const real = useDataSource() === 'real'
  const { data: mine, refresh } = useMyTeam()
  const { data: a, api, refresh: refreshA } = useAgency()
  const note = useNote()
  const [sent, setSent] = useState(false)          // sample only
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const ours = ourTeam(mine?.teams)
  const request = real ? mine?.request || null : (sent ? { team_id: 'sample', team: 'Saint Imperial' } : null)
  const other = request && real && ours && request.team_id !== ours.id   // a request to someone's agency (from its invite)
  const t = a?.team && !a.member ? a.team : null   // a team they own that's off
  const locked = t && (t.status === 'paused' || t.status === 'removed')
  const price = a?.prices?.plan_cents ?? AGENCY_PRICES.plan_cents

  const ask = async () => {
    if (request || busy) return
    if (!real) { setSent(true); note(`${REQ_WORDS}. Sample only`); return }
    setBusy(true)
    try { await TEAM.requestJoin(ours?.id); await refresh(); note(REQ_WORDS) } catch (e) { note(e.message) }
    setBusy(false)
  }
  const cancel = async () => {
    if (!real) { setSent(false); return }
    setBusy(true)
    try { await TEAM.cancelRequest(); await refresh(); note('Request cancelled') } catch (e) { note(e.message) }
    setBusy(false)
  }
  const retry = async () => {
    setBusy(true)
    try { await api.start({ name: t.name, npn: t.npn, size: t.size }); await refreshA(); note(real ? 'Trying your card again' : 'Paid. You’re an Agency Owner. Sample only') } catch (e) { note(START_REFUSAL[e.code] || e.message) }
    setBusy(false)
  }

  const line = request
    ? (other ? `Your request to join ${request.team || 'that team'} is with its owner` : REQ_WORDS)
    : t
      ? `${t.name} is off. Join our team, or start yours again`
      : 'Join our team: we get you contracted and you pay our team prices. Or run your own team'
  const chip = request ? <Chip tone="warn">Request sent</Chip> : t ? <Chip tone="mute">{t.name} · Off</Chip> : null
  const startWord = t?.status === 'pending' ? 'Try my card again' : t ? 'Start my team again' : 'Start your own team'
  const start = canPay && !locked
    ? (t?.status === 'pending'
      ? <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={retry} data-team-act="retry"><RotateCcw size={15} aria-hidden="true" />{startWord}</button>
      : <button type="button" className="tp-btn ov-ghost" onClick={() => setOpen(true)} data-team-act="start"><Building2 size={15} aria-hidden="true" />{startWord}<span className="b80-price"><span className="tp-money">{cMoney(price)}</span>/mo</span></button>)
    : null
  const actions = (
    <Pair>
      {request
        ? <button type="button" className="tp-btn ov-ghost" disabled={busy} onClick={cancel} data-team-act="cancel">Cancel request</button>
        : <button type="button" className="tp-primary fx-accent" disabled={busy} onClick={ask} data-team-act="join"><UserPlus size={15} aria-hidden="true" />Request to join our team</button>}
      {start}
    </Pair>
  )
  // P1181: the reason to join, from the price book: our team's prices next to the public ones.
  const team = { ...TEAM_PRICES, dialer_cents: DIALER_DEFAULTS.team_cents }
  const pub = { dialer_cents: DIALER_DEFAULTS.public_cents, leads_monthly_cents: BOOK.tiers[0].monthly_cents, setup_fee_cents: BOOK.setup.fee_cents, servicing_cents: BOOK.servicing_only_cents }
  const save = teamSavings(team, pub)
  const savings = request ? null : (
    <p className="b81-save" data-team-save>
      <b>Team prices:</b>
      {save.map(x => (
        <span key={x.key} data-save={x.key}>
          {x.now ? <>{x.label} <b className="tp-money">{x.now}</b>{x.was && <> <s className="tp-money">{x.was}</s></>}{x.note && <em>{x.note}</em>}</> : <b>{x.label}</b>}
        </span>
      ))}
    </p>
  )
  const drawer = canPay ? <StartDrawer open={open} onClose={() => setOpen(false)} prev={t} card={a?.card} price={price} /> : null
  return { line, chip, actions, savings, drawer, request, ask, cancel, busy, startWord, canStart: !locked, openStart: () => setOpen(true), price, icon: Users }
}
