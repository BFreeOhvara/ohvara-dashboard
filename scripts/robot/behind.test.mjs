// P1248: a save only the sample portal has is found, and one that exists, or that the page checks for first, isn't.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { behind } from './behind.mjs'

test('a button with nothing behind it', () => {
  const src = mkdtempSync(join(tmpdir(), 'robot-behind-')), put = (f, s) => { mkdirSync(join(src, f, '..'), { recursive: true }); writeFileSync(join(src, f), s) }
  try {
    put('hooks/agentRealData.js', 'export function useActionsReal() {\n  return {\n    // markLapsed comes later\n    addNote: t => save(t),\n    async moveIt() {},\n  }\n}\nconst lapse = { markLapsed: 1 }\n')
    put('hooks/fulRealData.js', 'export function useFulActionsReal() {\n  return {\n    finishTask: id => id,\n    ...more,\n  }\n}\n'); put('hooks/moreReal.js', 'export const more = { putBack: id => id }\n')
    put('hooks/admRealData.js', 'const actions = { setSpend: 1 }\n')
    put('template/data/index.js', 'const { onlyHere } = useSampleActions()\n')
    put('template/screens/Clients.jsx', 'const { addNote, moveIt, markLapsed } = useSampleActions()\nmarkLapsed?.(1)\n')
    put('template/m/AClient.jsx', 'const act = useSampleActions(), x = 1\nact.markLapsed?.(1); act.addNote(2); fact.other()\n')
    put('template/ful/Phone.jsx', 'const { finishTask, putBack, moveTask, bookIt } = useFulActions()\nconst can = !!moveTask\nbookIt()\n')
    put('adminshell/Agents.jsx', 'const { setSpend, setPaused } = useAdmActions()\nif (!setPaused) note("later")\n')
    const found = behind(src)
    assert.deepEqual(found.map(p => p.key), ['nothing behind full markLapsed', 'nothing behind va bookIt'])
    assert.match(found[0].did, /template\/m\/AClient\.jsx, template\/screens\/Clients\.jsx|template\/screens\/Clients\.jsx, template\/m\/AClient\.jsx/)
  } finally { rmSync(src, { recursive: true, force: true }) }
})
