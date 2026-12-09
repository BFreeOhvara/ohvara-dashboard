import { supabase } from './supabase'

// Prompt 751 — the rep's side of a portal call: a Twilio Voice Device joined to
// the policy's conference (fulfillment-voice answers it). Kept behind this
// small interface so the panel never touches the SDK and the harness can hand
// it a fake. The SDK is loaded only when a call starts.

async function token() {
  const { data, error } = await supabase.functions.invoke('twilio-token', { body: {} })
  if (error || !data?.token) throw new Error('Couldn\'t connect your phone line. Try again.')
  return data.token
}

const label = d => (d?.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') || 'Default'

/**
 * Join the call for `policyId` (the old cancellation phone) or `lineId` (P882: any VA call, a line the server opened
 * from a task or an accepted ring). Resolves once Twilio has the call; `onAccept` fires when the rep is in the
 * conference, `onEnd` when the rep's line drops.
 */
// P1120: a Team Leader drops in on a team call (teamCallId + mode listen | whisper | join).
// P1139: the agent's Dialer in headset mode (dialerSession: the session dialer-call opened with via 'browser').
export const voiceParams = ({ policyId, lineId, teamCallId, mode, dialerSession }) => (dialerSession ? { dialer_session: dialerSession } : teamCallId ? { team_call_id: teamCallId, mode: mode || 'listen' } : lineId ? { line_id: lineId } : { policy_id: policyId })
export async function connectVoice({ policyId, lineId, teamCallId, mode, dialerSession, onAccept, onEnd, onError }) {
  const { Device } = await import('@twilio/voice-sdk')
  const device = new Device(await token(), { codecPreferences: ['opus', 'pcmu'], closeProtection: true, logLevel: 'error' })
  device.on('tokenWillExpire', async () => { try { device.updateToken(await token()) } catch { /* the call keeps its media */ } })
  device.on('error', e => onError?.(e))
  const call = await device.connect({ params: voiceParams({ policyId, lineId, teamCallId, mode, dialerSession }) })
  call.on('accept', () => onAccept?.())
  for (const ev of ['disconnect', 'cancel', 'reject']) call.on(ev, () => onEnd?.())
  call.on('error', e => onError?.(e))

  return {
    mute: on => call.mute(on),
    sid: () => call.parameters?.CallSid || null,
    hangUp: () => { try { call.disconnect() } catch { /* already gone */ } },
    destroy: () => { try { device.destroy() } catch { /* already gone */ } },
    devices() {
      const a = device.audio
      if (!a) return { inputs: [], outputs: [], input: null, output: null, label: 'Headset' }
      const inputs = [...a.availableInputDevices.values()].map(d => ({ id: d.deviceId, label: label(d) }))
      const outputs = a.isOutputSelectionSupported ? [...a.availableOutputDevices.values()].map(d => ({ id: d.deviceId, label: label(d) })) : []
      const input = a.inputDevice?.deviceId || 'default'
      const output = [...(a.speakerDevices.get() || [])][0]?.deviceId || 'default'
      return { inputs, outputs, input, output, label: label(a.inputDevice || a.availableInputDevices.get('default')) }
    },
    setInput: id => device.audio?.setInputDevice(id),
    setOutput: id => device.audio?.speakerDevices.set(id),
  }
}

// The first time: ask for the mic. Returns 'granted' | 'prompt' | 'denied'.
export async function micState() {
  try {
    const s = await navigator.permissions?.query({ name: 'microphone' })
    return s?.state || 'prompt'
  } catch { return 'prompt' }
}

export async function askForMic() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  stream.getTracks().forEach(t => t.stop())
}
