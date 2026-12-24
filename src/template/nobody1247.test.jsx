// @vitest-environment jsdom
// P1247 — a new agent (no clients, no leads, like Nate Hester's account on Dec 11) opened Book a call and the whole page
// crashed: "Cannot read properties of undefined (reading 'ref')". The pop-ups that pick the first person on a list must
// work with nobody on it.
// Run: npx vitest run src/template/nobody1247.test.jsx
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const now = vi.hoisted(() => ({ clients: [], leads: [], calls: null, serve: false, status: { loading: false, error: null } }))
vi.mock('./data', async orig => ({
  ...await orig(),
  useSampleClients: () => ({ data: now.clients, isLoading: false, error: null }),
  useSampleLeads: () => ({ data: now.leads, isLoading: false, error: null }),
  useDataStatus: () => now.status,
}))
vi.mock('./useProducts', async orig => ({ ...await orig(), useProducts: () => ({ serve: now.serve, has: () => true, picked: [] }) }))
vi.mock('./ful/data', async orig => {
  const real = await orig()
  return { ...real, useFulCalls: () => { const r = real.useFulCalls(); return now.calls ? { ...r, data: now.calls } : r } }
})

import { BookCall, AddNote } from './TemplateFrame'
import { CallDrawer } from './ful/screens/Calendar'

const LEAD = { id: 'l1', first_name: 'Sam', last_name: 'Hill', stage: 'follow_up', owner: 'agent', state: 'TX', city: 'Austin' }
const show = el => render(<MemoryRouter>{el}</MemoryRouter>)
const btn = name => screen.getByRole('button', { name })

beforeAll(() => {
  window.matchMedia ||= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  window.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} }
  Element.prototype.animate ||= () => ({ finished: Promise.resolve(), cancel() {}, addEventListener() {} })
  Element.prototype.scrollIntoView ||= () => {}
})
beforeEach(() => Object.assign(now, { clients: [], leads: [], calls: null, serve: false, status: { loading: false, error: null } }))
afterEach(cleanup)

describe('Book a call with nobody on the list', () => {
  it('opens, says so, and Book it stays off', () => {
    show(<BookCall open onClose={() => {}} />)
    expect(screen.getByText('Nobody to book yet')).toBeTruthy()
    expect(btn('Book it').disabled).toBe(true)
  })

  it('says nothing about nobody while the data is still coming', () => {
    now.status = { loading: true, error: null }
    show(<BookCall open onClose={() => {}} />)
    expect(screen.queryByText('Nobody to book yet')).toBeNull()
    expect(btn('Book it').disabled).toBe(true)
  })

  it('a service call with leads but no clients: a name can be typed, nothing sends without one', () => {
    now.serve = true
    now.leads = [LEAD]
    show(<BookCall open onClose={() => {}} />)
    expect(screen.queryByText('Nobody to book yet')).toBeNull()
    for (const k of ['Service call', 'Cancellation call']) {
      fireEvent.click(screen.getByRole('radio', { name: k }))
      expect(screen.getByText('Type their name')).toBeTruthy()
    }
  })

  it('still picks the first person when there is one', () => {
    now.leads = [LEAD]
    show(<BookCall open onClose={() => {}} />)
    expect(screen.getAllByText('Sam Hill').length).toBeGreaterThan(0)
  })
})

describe('the same mistake next door', () => {
  it('Add a note with no clients says so and cannot save', () => {
    show(<AddNote open onClose={() => {}} />)
    expect(screen.getByText('No clients yet')).toBeTruthy()
    expect(btn('Save note').disabled).toBe(true)
  })

  it('a VA call that is not on the list says so, with no calls and with other calls', () => {
    now.calls = []
    show(<CallDrawer id="cl-gone" onClose={() => {}} />)
    expect(screen.getByText('Not one of your calls')).toBeTruthy()
    cleanup()
    now.calls = null
    show(<CallDrawer id="cl-gone" onClose={() => {}} />)
    expect(screen.getByText('Not one of your calls')).toBeTruthy()
  })
})
