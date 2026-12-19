// P1190 — the Call sheet's plain logic (no React): what an ended call was, how long, and what No answer did.
// Screens: template/DeedstoneCall.jsx. Server: help-voice ds_* → deedstone_call_finish (migration 354).

// A call shorter than this that connected may have been a voicemail picking up: the pop-up puts No answer first.
export const SHORT_SECS = 15

// What an ended call row was: 'auto_no_answer' (the lead didn't pick up; the system marked it), 'talked' (connected),
// or 'none' (never reached the lead: the agent didn't answer or press 1, hung up while it rang, or Undo).
export function callOutcomeOf(row) {
  if (!row || row.status !== 'ended') return null
  if (row.outcome === 'no_answer' && row.outcome_auto) return 'auto_no_answer'
  if (row.connected_at) return 'talked'
  return 'none'
}

export function callLen(secs) {
  const s = Number(secs)
  if (secs == null || Number.isNaN(s)) return 'just now'
  if (s < 60) return `${Math.max(0, Math.round(s))} s`
  return `${Math.round(s / 60)} min`
}

export const isShortCall = secs => secs != null && Number(secs) < SHORT_SECS

// What No answer did, in the agent's words. r: the call row (outcome_flow, texted) or my_call_outcome's answer (flow, texted).
export function noAnswerWords(r, first = 'them') {
  const flow = r?.outcome_flow || r?.flow || 'logged'
  if (flow === 'hot') {
    return r?.texted
      ? `We marked it no answer and texted ${first}: “Is now a bad time?”`
      : 'We marked it no answer. They were texted in the last hour, so no second text.'
  }
  if (flow === 'no_show') return `Marked no show. We text ${first} a link to rebook and our team calls them.`
  return 'We marked it no answer on their timeline.'
}

// The lead the result pop-up shows: the caller's own (a Hot leads row), else the agent's lead, else enough of one to ask.
export function leadForCall(target, leads = [], override = null) {
  if (override) return override
  if (!target?.id) return null
  const found = (leads || []).find(l => l.id === target.id)
  if (found) return found
  const [firstName, ...rest] = String(target.name || 'Your lead').trim().split(/\s+/)
  return { id: target.id, first_name: firstName, last_name: rest.join(' '), phone: target.phone || '', stage: 'showed', events: [] }
}
