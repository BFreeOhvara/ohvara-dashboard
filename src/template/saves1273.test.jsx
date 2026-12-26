// @vitest-environment jsdom
// P1273 — Lapsed, "Still on the books?" and a message to the team wait for the database: nothing says done before it said yes.
// Run: npx vitest run src/template/saves1273.test.jsx
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

const now = vi.hoisted(() => ({ source: 'real', actions: {}, said: [], calls: [] }))
vi.mock('./data', () => ({ useDataSource: () => now.source, useSampleActions: () => now.actions }))
vi.mock('./ful/data', () => ({ agentOpensSaveCall: x => now.calls.push(x) }))
vi.mock('./kit', () => { const note = t => now.said.push(t); note.bad = t => now.said.push(`BAD ${t}`); return { useNote: () => note } })
vi.mock('../hooks/useDirectMessages', () => ({ useSendDm: () => ({ mutateAsync: async () => {} }) }))
import { useAnswer, useLapse, useTeamMessage, noTeam } from './clientSaves'
import { useSaved } from './useSendBox'

const C = (id, first) => ({ id, client_first_name: first, client_last_name: 'Lee', state: 'TX', city: 'Austin' })
const [ann, bo, cy] = [C('a', 'Ann'), C('b', 'Bo'), C('c', 'Cy')]
beforeEach(() => Object.assign(now, { source: 'real', actions: {}, said: [], calls: [] }))
afterEach(cleanup)

describe('Still on the books?', () => {
  it('one save per draft date; says which didn’t save and keeps them', async () => {
    const answerChecks = vi.fn(async ({ draft }) => (draft === '2026-12-05' ? { ok: false, why: 'This check already moved on.' } : { ok: true }))
    const clientsAgain = vi.fn(async () => {})
    now.actions = { answerChecks, clientsAgain }
    const { result } = renderHook(() => useAnswer())
    let ids
    await act(async () => { ids = await result.current.answer([{ draft: '2026-12-01', clients: [ann, bo], fellOff: ['b', 'c'] }, { draft: '2026-12-05', clients: [cy], fellOff: ['b', 'c'] }]) })
    expect(answerChecks.mock.calls.map(c => c[0])).toEqual([{ yes: ['a'], no: ['b'], draft: '2026-12-01' }, { yes: [], no: ['c'], draft: '2026-12-05' }])
    expect(ids).toEqual(['a', 'b'])
    expect(now.said).toEqual(['BAD Not saved: Cy Lee. This check already moved on. The other 2 are saved.'])
    expect(clientsAgain).toHaveBeenCalledOnce()
    expect(now.calls).toEqual([]) // no made-up save call on a real account
  })
  it('a second tap while the first is waiting sends nothing', async () => {
    let free
    const answerChecks = vi.fn(() => new Promise(r => { free = r }))
    now.actions = { answerChecks }
    const { result } = renderHook(() => useAnswer())
    await act(async () => { result.current.answer([{ draft: 'd', clients: [ann] }]); result.current.answer([{ draft: 'd', clients: [ann] }]) })
    expect(answerChecks).toHaveBeenCalledOnce()
    expect(now.said).toEqual([])
    await act(async () => free({ ok: true }))
    expect(now.said).toEqual(['Ann Lee: still on the books'])
  })
  it('the sample portal still makes its own save call', async () => {
    Object.assign(now, { source: 'sample', actions: { answerChecks: () => {} } })
    const { result } = renderHook(() => useAnswer())
    await act(() => result.current.answer([{ draft: 'd', clients: [ann], fellOff: ['a'] }]))
    expect(now.calls).toMatchObject([{ who: 'Ann Lee', why: 'off_books' }])
    expect(now.said).toEqual(['Ann Lee: our team is calling to save it'])
  })
})

describe('Lapsed', () => {
  it.each([[true, true, 'Ann Lee marked lapsed. Our team is calling to get it back on'], ['already', true, 'Ann Lee is already marked. Our team is on it'], [false, false, undefined]])('server says %s', async (back, closes, words) => {
    now.actions = { markLapsed: async () => back }
    const { result } = renderHook(() => useLapse())
    let r
    await act(async () => { r = await result.current.lapse(ann, '2026-12-26') })
    expect(r).toBe(closes)
    expect(now.said[0]).toBe(words)
    expect(now.calls).toEqual([])
  })
})

describe('A message to the team', () => {
  it('the first one goes to the database under the client’s id', async () => {
    const sendMessage = vi.fn(async () => true)
    now.actions = { sendMessage }
    const keep = vi.fn()
    const { result } = renderHook(() => useTeamMessage(ann, undefined, keep))
    act(() => result.current.setText(' Hi '))
    await act(() => result.current.submit())
    expect(sendMessage).toHaveBeenCalledWith('a', 'Hi')
    expect(keep).not.toHaveBeenCalled()
    expect(result.current.text).toBe('')
    expect(now.said).toEqual(['Message sent to the team'])
  })
  it('keeps what they typed when it didn’t save', async () => {
    now.actions = { sendMessage: async () => false }
    const { result } = renderHook(() => useTeamMessage(ann))
    act(() => result.current.setText('Hi'))
    await act(() => result.current.submit())
    expect(result.current.text).toBe('Hi')
    expect(now.said).toEqual([])
  })
  it('a client our team doesn’t work has no box', () => { expect(noTeam({ team_works: false })).toBe(true); expect(noTeam(ann)).toBe(false) })
})

it('useSaved: the words and what comes after only once it saved', async () => {
  const done = vi.fn()
  const { result } = renderHook(() => useSaved())
  await act(() => result.current.saved(async () => false, 'Put back', done))
  expect(done).not.toHaveBeenCalled(); expect(now.said).toEqual([])
  await act(() => result.current.saved(async () => true, 'Put back', done))
  expect(done).toHaveBeenCalledOnce(); expect(now.said).toEqual(['Put back'])
})
