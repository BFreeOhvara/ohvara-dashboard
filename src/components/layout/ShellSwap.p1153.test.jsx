// @vitest-environment jsdom
// P1153 — an invited agent with nothing paid, billing enforced on (Nate's account on Dec 11): every agent page renders
// the agent shell. Never the old green-sidebar pages, never the old "Your portal access is paused" lock screen.
// Run: npx vitest run src/components/layout/ShellSwap.p1153.test.jsx
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const who = vi.hoisted(() => ({ profile: null }))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    // agent_portal_access for Nate: nothing bought.
    rpc: () => Promise.resolve({ data: { self: false, servicing: false, leads: false, unlocked: false }, error: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }),
    functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
    auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  },
}))
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ profile: who.profile, session: who.profile ? { user: { id: who.profile.id } } : null, loading: false, refreshProfile: async () => {}, signOut: async () => {} }),
}))
vi.mock('../../hooks/useAppSettings', () => ({ useAppSettings: () => ({ data: { agent_billing_enforced: true } }) }))
vi.mock('../../template/AgentShell', () => ({ default: () => <div data-testid="agent-shell">new shell</div> }))
vi.mock('../../fulshell/FulfillShell', () => ({ default: () => <div data-testid="ful-shell">ful shell</div> }))
vi.mock('../../adminshell/AdminShell', () => ({ default: () => <div data-testid="admin-shell">admin shell</div> }))

import { ShellSwap } from './ShellSwap'

const NATE = { id: '2992fd80-test', role: 'agent', full_name: 'Nate Test', signup_source: 'invite', billing_status: 'none', billing_exempt: false, leads_status: 'none' }

function Where() {
  const { pathname } = useLocation()
  return <div data-testid="where">{pathname}</div>
}

function mount(path) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <ShellSwap>
          {/* Stands in for today's old routes: if ShellSwap ever falls back to its children, this shows. */}
          <Routes><Route path="*" element={<div data-testid="old-portal">old portal</div>} /></Routes>
        </ShellSwap>
        <Where />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

afterEach(() => { cleanup(); who.profile = null })

describe('P1153: invited agent, billing enforced, nothing paid', () => {
  const PAGES = ['/agent', '/agent/leads', '/agent/clients', '/agent/calendar', '/agent/activity', '/agent/billing', '/agent/dialer', '/agent/submit', '/agent/more', '/agent/team', '/settings', '/messages']
  for (const path of PAGES) {
    it(`${path} renders the agent shell, never the old portal or a lock`, async () => {
      who.profile = NATE
      mount(path)
      await waitFor(() => expect(screen.getByTestId('agent-shell')).toBeTruthy())
      expect(screen.queryByTestId('old-portal')).toBeNull()
      expect(document.body.textContent).not.toMatch(/portal access is paused|weekly subscription|\/week/i)
    })
  }

  it('a VA at a Fulfillment page gets the Fulfillment shell, never the old pages', async () => {
    who.profile = { id: 'va-1', role: 'fulfillment', full_name: 'Va Test' }
    mount('/fulfillment')
    await waitFor(() => expect(screen.getByTestId('ful-shell')).toBeTruthy())
    expect(screen.queryByTestId('old-portal')).toBeNull()
  })
})
