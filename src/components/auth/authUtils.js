import { Check, ShieldCheck, Phone } from 'lucide-react'
// Prompt 781 — helpers the signed-out pages share (kept out of AuthShell.jsx
// so that file only exports components).

export const SUPPORT_EMAIL = 'support@ohvara.com'

// Phones: when a field gets focus and the on-screen keyboard opens, nudge the
// page so the form's submit button stays above the keyboard too (as long as
// the focused field still fits on screen). Use as a <form onFocus>.
export function keepSubmitVisible(e) {
  if (!(e.target instanceof HTMLInputElement) || window.innerWidth >= 768) return
  const field = e.target
  const btn = e.currentTarget.querySelector('button[type="submit"]')
  setTimeout(() => {
    const vv = window.visualViewport
    if (!btn || !vv || document.activeElement !== field) return
    const fieldTop = field.getBoundingClientRect().top - vv.offsetTop
    const over = btn.getBoundingClientRect().bottom - vv.offsetTop + 12 - vv.height
    if (over > 0 && fieldTop - over > 8) window.scrollBy({ top: over, behavior: 'smooth' })
  }, 350)
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// What an agent gets (Sign-up and an agent's invite). [icon, title, line].
export const AGENT_PERKS = [
  [ShieldCheck, 'Servicing', 'Optional. If you’d like, we keep the policies you close on the books.'],
  [Phone, 'Leads', 'Opens soon. If you want them, set a weekly spend and we bring you people to sell to.'],
  [Check, 'Opens right away', 'Pick what you want and your portal opens as soon as your payment is confirmed.'],
]

// P1162: a US cell: 10 digits, real area code and exchange (no 0 or 1 first). Takes digits or any phone-like text.
export const validUsPhone = v => {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d)
}
