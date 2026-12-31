// P1250 — the agent's old-policy cards: my_old_policies. Null = not on for them, and nothing shows. Sample: oldPolicySample1250.js.
import { OLD } from '../hooks/oldPolicyReal1250'
import { useState } from 'react'
import { useKept } from '../hooks/useKept'
import { readKept } from '../lib/keep.js'
import { useAllAgain } from '../hooks/callSheetReal1241'
import { useNote } from './kit'
import { useDataSource } from './data'
import { oldOn, SAMPLE_OLD } from './oldPolicySample1250'

export function useOldPolicies(on = true) {
  const real = useDataSource() === 'real', api = real ? OLD : SAMPLE_OLD
  const key = real ? 'old-policies' : `old-policies-sample-${oldOn()}`
  return { ...useKept(key, api.mine, on), api, real, again: () => readKept(key, api.mine, { fresh: true }) }
}
// One tap on a card. P1281: a call may have moved, so the calendar reads again.
export function useAct({ put, reload, api, real }) {
  const note = useNote(), [busy, setBusy] = useState(false), again = useAllAgain()
  const act = async (x, a, p, said) => {
    setBusy(true)
    try { put(await api.act(x.id, a, p)); if (real && 'mine' in x) again(); if (said) note(said); return true } catch (e) { note.bad(/fetch|network/i.test(e.message) ? 'No internet. Nothing changed' : e.message); reload(); return false } finally { setBusy(false) }
  }
  return [busy, act]
}
