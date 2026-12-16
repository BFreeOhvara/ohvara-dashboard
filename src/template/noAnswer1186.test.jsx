// @vitest-environment jsdom
// P1186 — the No answer hook: the row leaves at once, the toast says what went out with Undo, Undo brings the row back,
// and a failed save keeps the row and shows the error.
// Run: npx vitest run src/template/noAnswer1186.test.jsx
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useNoAnswer } from './noAnswer1186'

function List({ rx, rows }) {
  const na = useNoAnswer(rx)
  return (
    <div>
      <ul>{rows.filter(r => !na.gone(r.key)).map(r => (
        <li key={r.key} data-testid="row">{r.name}<button type="button" onClick={() => na.mark(r.key, r.id, r.name)}>No answer</button></li>
      ))}</ul>
      {na.toast}
    </div>
  )
}
const ROWS = [{ key: 'h-1', id: 'l1', name: 'Brayden Freeman' }, { key: 'h-2', id: 'l2', name: 'Sam Hill' }]
const deferred = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b }); return { p, res, rej } }

afterEach(cleanup)

describe('No answer', () => {
  it('takes the row off at once, then shows what went out, with Undo that brings it back', async () => {
    const d = deferred()
    const calls = []
    const rx = { noAnswer: id => { calls.push(['no', id]); return d.p }, undoNoAnswer: async id => { calls.push(['undo', id]); return { text_went: false } } }
    render(<List rx={rx} rows={ROWS} />)
    fireEvent.click(screen.getAllByText('No answer')[0])
    expect(screen.getAllByTestId('row').map(r => r.textContent)).toEqual(['Sam HillNo answer'])
    await act(async () => { d.res({ next: 'texts', texted: true, text_at: new Date().toISOString(), first: 'Brayden' }) })
    expect(screen.getByRole('status').textContent).toContain('Texted Brayden: “Is now a bad time?” They’re back on your follow-up texts.')
    await act(async () => { fireEvent.click(screen.getByText('Undo')) })
    expect(calls).toEqual([['no', 'l1'], ['undo', 'l1']])
    expect(screen.getAllByTestId('row')).toHaveLength(2)
    expect(screen.getByRole('status').textContent).toContain('Brayden is back in Hot leads. No text went out.')
  })

  it('keeps the row and shows the error when saving fails', async () => {
    const rx = { noAnswer: async () => { throw new Error('Couldn’t save that.') }, undoNoAnswer: async () => ({}) }
    render(<List rx={rx} rows={ROWS} />)
    await act(async () => { fireEvent.click(screen.getAllByText('No answer')[1]) })
    expect(screen.getAllByTestId('row')).toHaveLength(2)
    expect(screen.getByRole('status').textContent).toContain('Sam is still here. Couldn’t save that.')
    expect(screen.queryByText('Undo')).toBeNull()
  })
})
