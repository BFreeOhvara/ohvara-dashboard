// P1205 — how a deal looks in #🎉-wins, and the channel's pinned info post. Pure (tested in test/cards.test.js).
// Card fields, always all four, in Brayden's order (Dec 18): Name · AP · Draft · Carrier. Anything the agent didn't say
// is just blank (never dropped). Draft = the date, or "Immediately" when it drafts the day it was posted (IMM).
import { money, dayOf } from './parse.js'
import { BRAND } from './schedule.js'

const BLANK = '\u200b'                           // Discord won't take an empty field; a zero-width space shows as blank
const val = v => (v == null || String(v).trim() === '' ? BLANK : String(v).trim().slice(0, 1024))

export function draftField(draft, postedAt) {
  if (!draft || !/^\d{4}-\d{2}-\d{2}$/.test(draft)) return null
  if (postedAt && dayOf(Date.parse(postedAt)) === draft) return 'Immediately'
  const [y, m, d] = draft.split('-').map(Number)
  const opts = { timeZone: 'UTC', month: 'short', day: 'numeric' }
  const thisYear = postedAt ? new Date(Date.parse(postedAt)).getUTCFullYear() : new Date().getUTCFullYear()
  if (y !== thisYear && y !== thisYear + 1) opts.year = 'numeric'
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', opts)
}

// w: team_win_json (name, ap, carrier, draft, posted_at). → a Discord embed.
export function winCard(w = {}, { title = 'New deal 🎉' } = {}) {
  const ap = Number(w.ap) > 0 ? money(w.ap) : null
  const card = {
    title,
    color: BRAND.roseGold,
    thumbnail: { url: BRAND.logo },
    fields: [
      { name: 'Name', value: val(w.name), inline: true },
      { name: 'AP', value: val(ap), inline: true },
      { name: 'Draft', value: val(draftField(w.draft, w.posted_at)), inline: true },
      { name: 'Carrier', value: val(w.carrier), inline: true },
    ],
    footer: { text: 'Saint Imperial Group', icon_url: BRAND.avatar },
  }
  if (w.posted_at && Number.isFinite(Date.parse(w.posted_at))) card.timestamp = new Date(Date.parse(w.posted_at)).toISOString()
  return card
}

// The webhook body for a card. silent: no notification sound (re-posts).
export const cardBody = (w, { silent = false } = {}) => ({ content: '', embeds: [winCard(w)], ...(silent ? { flags: 1 << 12 } : {}) })

// The name on a posted card (to tell whether it needs re-wording).
export const cardName = m => (m?.embeds?.[0]?.fields || []).find(f => f.name === 'Name')?.value

// ── The pinned info post at the top of #🎉-wins ─────────────────────────────────────────────────────────────────────
export const INFO_TITLE = '🎉 Wins'
export function infoBody() {
  const description = [
    'Every approved deal on the team lands here on its own. Nobody types in this channel.',
    '',
    '**Where they come from**',
    'Deals posted in the team WhatsApp, and deals marked Sold in the Ohvara portal.',
    '',
    '**What each card shows**',
    'Name · AP · Draft date · Carrier',
    '',
    '**Posting your deal**',
    'Post it in the team WhatsApp any way you like. The bot reads it. Anything you leave out just shows blank on your card.',
    '',
    '**Only approved deals**',
    'Underwriting, pending and submitted deals wait until they\'re approved.',
  ].join('\n')
  return {
    content: '',
    embeds: [
      { title: INFO_TITLE, description, color: BRAND.roseGold, thumbnail: { url: BRAND.logo } },
      { ...winCard({ name: 'Jordan Smith', ap: 1234.56, draft: '2027-01-03', carrier: 'Ethos', posted_at: '2026-12-18T18:00:00Z' }, { title: 'Example: New deal 🎉' }), timestamp: undefined },
    ],
    flags: 1 << 12,
  }
}
export const isInfoPost = m => (m?.embeds || []).some(e => e.title === INFO_TITLE)
