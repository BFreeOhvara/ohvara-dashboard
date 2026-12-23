// P1235 — Athena on the real database, for the agent portal (template/useAthena35.js). Kept out of src/template, which holds
// sample-only code (templateScan.test.js).
import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { athenaApi } from '../lib/athenaApi1235'
import { TRACKER_MOVED } from '../lib/team1120'

export const ATHENA35 = athenaApi(supabase)
// She changed something: whatever is on the screen reads itself again.
export function usePortalAgain() {
  const qc = useQueryClient()
  return useCallback(() => { qc.invalidateQueries(); window.dispatchEvent(new Event(TRACKER_MOVED)) }, [qc])
}
// Talking: the voice company's piece loads only when they tap the microphone.
export const loadVoice = async () => new (await import('retell-client-js-sdk')).RetellWebClient()
