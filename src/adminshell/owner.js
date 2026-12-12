import { useAccount } from '../template/kit'
import { useAuth } from '../hooks/useAuth'

// P1004 — only the owner (Brayden, profiles.is_owner, migration 275) may invite another admin; every other admin gets
// Agent and Fulfillment. send-agent-invite, claim-invite and the rep_invites insert rule refuse it too, so hiding the
// choice is only the polite half. Signed out (the /preview/admin sample) you are the sample owner.
export function useIsOwner() {
  const { live } = useAccount()
  const { profile } = useAuth()
  return live ? profile?.is_owner === true : true
}
export const ROLE_WORD = { agent: 'Agent', fulfillment: 'Fulfillment', admin: 'Admin' }
export const roleOptions = owner => [{ key: 'agent', label: 'Agent' }, { key: 'fulfillment', label: 'Fulfillment' }, ...(owner ? [{ key: 'admin', label: 'Admin' }] : [])]

// P1151 — Brayden's invite to Nate (Dec 11) was refused twice (400) before it went: the form only checked "5+
// characters", then closed and cleared itself while the function said "Enter a valid email". The same checks as
// send-agent-invite (EMAIL_RE, toE164) now run in the form: '' = fine, else a line under the field and no Send.
export function inviteToError(via, to) {
  const t = String(to || '').trim()
  if (!t || via === 'link') return ''
  if (via === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? '' : 'That email doesn’t look right. Check for a typo, like a missing .com.'
  const d = t.replace(/\D/g, '')
  return d.length === 10 || (d.length === 11 && d[0] === '1') ? '' : 'Type a 10-digit US mobile number.'
}
