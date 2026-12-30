// P1205 — how a deal looks in #🎉-wins, and the channel's pinned info post. Pure (tested in test/cards.test.js).
// One line per item in the card body (Brayden, Dec 18: side-by-side fields wrapped mid-word on phones), always all four,
// in his order: Name · AP · Draft · Carrier. Anything the agent didn't say stays blank ("**Carrier:**" and nothing).
// The AP is bold. Draft = the date, or "Immediately" when it drafts the day it was posted (IMM). The card's time is when
// the deal was posted in WhatsApp. No logo thumbnail (it took a third of the width; Brayden wants room for full names);
// the small SIG logo stays in the footer. A long name wraps only between words: a hyphenated name stays whole.
import { money, dayOf } from './parse.js'
import { BRAND } from './schedule.js'

// Agents' text goes in as plain text: Discord markdown characters are escaped so a name like "selena_l" shows as typed.
const esc = v => String(v).replace(/[\\*_~`|>]/g, m => '\\' + m)
const val = v => (v == null || String(v).trim() === '' ? '' : esc(String(v).trim().replace(/\s+/g, ' ').slice(0, 200)))

// Word joiner after each hyphen so "Montgomery-Johnson" never splits at the hyphen.
const nameVal = v => val(v).replace(/-/g, '-\u2060')

export function draftField(draft, postedAt) {
  if (!draft || !/^\d{4}-\d{2}-\d{2}$/.test(draft)) return null
  if (postedAt && dayOf(Date.parse(postedAt)) === draft) return 'Immediately'
  const [y, m, d] = draft.split('-').map(Number)
  const opts = { timeZone: 'UTC', month: 'short', day: 'numeric' }
  const thisYear = postedAt ? new Date(Date.parse(postedAt)).getUTCFullYear() : new Date().getUTCFullYear()
  if (y !== thisYear && y !== thisYear + 1) opts.year = 'numeric'
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', opts)
}

// The card body: one line each. (Exported for tests.)
export function cardLines(w = {}) {
  const ap = Number(w.ap) > 0 ? money(w.ap) : null
  return [
    `**Name:** ${nameVal(w.name)}`.trimEnd(),
    `**AP:** ${ap ? `**${ap}**` : ''}`.trimEnd(),
    `**Draft:** ${val(draftField(w.draft, w.posted_at))}`.trimEnd(),
    `**Carrier:** ${val(w.carrier)}`.trimEnd(),
  ]
}

// w: team_win_json (name, ap, carrier, draft, posted_at = when it was posted in WhatsApp). → a Discord embed.
export function winCard(w = {}, { title = 'New deal 🎉' } = {}) {
  const card = {
    title,
    description: cardLines(w).join('\n'),
    color: BRAND.roseGold,
    footer: { text: 'Saint Imperial Group', icon_url: BRAND.avatar },
  }
  if (w.posted_at && Number.isFinite(Date.parse(w.posted_at))) card.timestamp = new Date(Date.parse(w.posted_at)).toISOString()
  return card
}

// The webhook body for a card. silent: no notification sound (re-posts).
export const cardBody = (w, { silent = false } = {}) => ({ content: '', embeds: [winCard(w)], ...(silent ? { flags: 1 << 12 } : {}) })

// ── The pinned info post at the top of #🎉-wins ─────────────────────────────────────────────────────────────────────
export const INFO_TITLE = '🎉 Wins'
// submit (P1282): the team submits deals in Ohvara now, and the bot posts them here and in WhatsApp.
export function infoBody({ submit = false } = {}) {
  const description = [
    'Every approved deal on the team lands here on its own. Nobody types in this channel.',
    '',
    '**Where they come from**',
    submit ? 'Deals submitted in Ohvara, and deals typed in the team WhatsApp.' : 'Deals posted in the team WhatsApp, and deals marked Sold in the Ohvara portal.',
    '',
    '**What each card shows**',
    'Name · AP · Draft date · Carrier',
    '',
    '**Posting your deal**',
    submit ? 'Open Ohvara and tap **Submit a deal**. It takes about 15 seconds. We post it here and in WhatsApp for you, and it counts right away.\n<https://portal.ohvara.com/agent?deals=new>\nNo Ohvara account yet? Post it in the team WhatsApp and the bot reads it.'
      : 'Post it in the team WhatsApp any way you like. The bot reads it. Anything you leave out just shows blank on your card.',
    '',
    '**Only approved deals**',
    'Underwriting, pending and submitted deals wait until they\'re approved.',
  ].join('\n')
  return {
    content: '',
    embeds: [
      { title: INFO_TITLE, description, color: BRAND.roseGold, thumbnail: { url: BRAND.logo } },
      winCard({ name: 'Jordan Smith', ap: 1234.56, draft: '2027-01-03', carrier: 'Ethos' }, { title: 'Example: New deal 🎉' }),
    ],
    flags: 1 << 12,
  }
}
export const isInfoPost = m => (m?.embeds || []).some(e => e.title === INFO_TITLE)
