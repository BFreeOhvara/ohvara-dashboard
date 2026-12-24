// Day lists for the pickers on a person's page and the training sheet: the next 90 days, or the last 60.
import { dayDate } from '../lib/tracker1223.js'
const pad = n => String(n).padStart(2, '0')
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dayList = ahead => Array.from({ length: ahead ? 90 : 60 }, (_, i) => {
  const d = new Date(); d.setDate(d.getDate() + (ahead ? i : -i))
  return { value: ymd(d), label: i === 0 ? 'Today' : i === 1 ? (ahead ? 'Tomorrow' : 'Yesterday') : dayDate(d) }
})
