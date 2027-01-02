import { needsLeader } from '../lib/forms1239.js'

// A turn whose form the bot fills in isn't the leader's to do (Agents1244.jsx, and the new look's Agents.jsx).
export const notTheBots = (lines, d, rules) => { const bot = new Set(d.forms?.on ? needsLeader(d.people, rules).filter(x => x.form?.tk === 'upline').map(x => x.id) : [])
  return bot.size ? lines.map(l => { const all = bot.has(l.person_id) ? l.all.filter(a => a.key !== 'upline') : l.all; return all.length === l.all.length ? l : all.length ? { ...l, all, top: all[0], more: all.length - 1 } : null }).filter(Boolean) : lines }
