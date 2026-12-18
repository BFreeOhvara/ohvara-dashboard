// P1192 — agents set their real name by messaging the bot ("My name is John Smith"). The name is saved against the
// number WhatsApp says sent it (so nobody can name someone else), once: after that only a Leader can change it (Discord
// /name, or Set name on the Team page). The bot never messages anyone first and never posts in the group: it only replies
// inside a chat the agent started, rate-limited, and goes quiet in a chat where a person is answering from the phone.
import { readName, nameReply, makeLimiter } from './pure.js'
import { rpc, TEAM } from './services.js'

export const nameHealth = { dms: 0, names_saved: 0, replies: 0, held: 0 }
const HOUR = 60 * 60 * 1000
const limiter = makeLimiter({ perChat: 3, chatWindow: HOUR, perMinute: 20, perDay: 300, gaps: { unnamed: 6 * HOUR, locked: HOUR } })

// → the reply text to send, or null. sender: '+1…' (or 'lid:…'), chat: the chat id the reply goes to.
export async function nameFromDM(text, sender, pushName, chat) {
  nameHealth.dms++
  if (!sender) return null
  const read = readName(text)
  const r = await rpc('team_wa_self_name', { p_team: TEAM(), p_sender: sender, p_wa_name: pushName || null, p_name: read.name || null })
  if (r?.state === 'saved') nameHealth.names_saved++
  const reply = nameReply(r)
  if (!reply) return null
  if (!limiter.ok(chat, r.state)) { nameHealth.held++; return null }
  nameHealth.replies++
  return reply
}
