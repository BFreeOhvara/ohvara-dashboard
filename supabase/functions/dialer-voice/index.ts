// dialer-voice — P1130, Twilio's webhooks for the Dialer: the agent's leg (call-through handed over by help-voice, or
// the desktop ring), the conference ending, each lead's answer (machine detection) and each lead leg ending.
// Logic: _shared/dialer.ts. Every request must carry a valid X-Twilio-Signature.
//
// Deploy WITHOUT jwt verification (Twilio calls it), only on Brayden's yes:
//   npx.cmd supabase functions deploy dialer-voice --no-verify-jwt --remote=jjextitmbptoaolacocs
import { createClient } from 'npm:@supabase/supabase-js'
import { readTwilioRequest, twilioClient } from '../_shared/twilio.ts'
import { voiceEvent, twiml, type DialerStore } from '../_shared/dialer.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')
const PUBLIC_URL = `${SUPABASE_URL}/functions/v1/dialer-voice`
// P1143: the recorded press-1 greeting (public/hold/dialer-press-1.mp3 on the portal, like the hold music).
const PRESS_ONE_URL = 'https://portal.ohvara.com/hold/dialer-press-1.mp3'
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const store: DialerStore = {
  async rpc(fn, args) {
    const { data, error } = await admin.rpc(fn, args)
    if (error) throw new Error(`${fn}: ${error.message}`)
    return data
  },
}

Deno.serve(async req => {
  if (req.method !== 'POST' || !SID || !TOKEN) return new Response('Not found', { status: 404 })
  const { form, query, ok } = await readTwilioRequest(req, TOKEN, PUBLIC_URL)
  if (!ok) return new Response('Bad signature', { status: 403 })
  try {
    return await voiceEvent(store, twilioClient(SID, TOKEN), { voiceUrl: PUBLIC_URL, pressOneUrl: PRESS_ONE_URL }, query, form)
  } catch (e) {
    console.error('dialer-voice', query.get('step'), (e as Error).message)
    return twiml(query.get('step') === 'lead' ? '<Hangup/>' : '')
  }
})
