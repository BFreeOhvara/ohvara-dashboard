import { useState } from 'react'
import { FileUp, Mail, QrCode, UserPlus } from 'lucide-react'
import { useNote } from './kit'

// Saves, reads again and says so. Shared by the Agents list, a person's page and the Add sheets. done = the words, or what gives them once it's saved.
export function useRun(reload, real) {
  const note = useNote()
  const [busy, setBusy] = useState(false)
  const run = async (fn, done) => {
    setBusy(true)
    try { await fn(); await reload(); const word = typeof done === 'function' ? done() : done; if (word) note(`${word}${real ? '' : '. Sample only'}`); return true } catch (e) { note.bad(e.message || 'That didn’t work. Try again.'); return false } finally { setBusy(false) }
  }
  return { busy, run }
}

// Add's rows. steps = the team's people have steps (our own team). file = an admin: they bring in Eterna's file, and have no link of their own. xcel = the course report.
export const addItems = ({ steps, invite = false, waiting = 0, file = false, xcel = false }) => [
  invite && ['invite', 'Invite by email or text', waiting ? `${waiting} waiting for an answer` : 'They get a link to join the team', Mail],
  invite && ['link', steps && !file ? 'My sign-up link' : 'Sign-up link', 'They scan it or tap it', QrCode],
  steps && ['add', 'Add by hand', 'Type their name and where they are', UserPlus],
  steps && file && ['file', 'Update from a file', 'An Eterna export or the onboarding sheet', FileUp],
  steps && xcel && ['xcel', file ? 'Upload XCEL report' : 'Update from a file', 'The course report from XCEL', FileUp],
].filter(Boolean)
