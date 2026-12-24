// P1242 — announcements, contests and interview questions on the real database (migration 371). The server decides who sees
// and does what; a team that isn't switched on gets { on: false }. Pictures live in a private bucket, shown by short links.
import { onAccountReset } from './accountScope.js'

const BUCKET = 'team-news'
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const rpc = async (db, fn, args) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}
// A picture's link is kept for most of its hour, so a refresh doesn't make the picture blink.
const links = new Map()
onAccountReset(() => links.clear())
async function signed(db, paths) {
  const need = paths.filter(p => !(links.get(p)?.until > Date.now()))
  if (need.length) {
    const { data } = await db.storage.from(BUCKET).createSignedUrls(need, 3600)
    for (const x of data || []) if (x.signedUrl) links.set(x.path, { url: x.signedUrl, until: Date.now() + 50 * 60e3 })
  }
  return p => links.get(p)?.url || null
}
const drop = (db, path) => { if (path) db.storage.from(BUCKET).remove([path]).then(() => {}, () => {}) }

export const newsApi = db => ({
  // rows as lib/announce1242.js reads them; `path` = the picture's place in storage, `picture` = its link.
  async mine() {
    const d = await rpc(db, 'team_news_mine')
    const paths = (d?.rows || []).map(a => a.picture).filter(Boolean)
    const link = paths.length ? await signed(db, paths).catch(() => () => null) : () => null
    return { ...d, seen: Date.now(), rows: (d?.rows || []).map(a => ({ ...a, path: a.picture, picture: a.picture ? link(a.picture) : null })) }
  },
  read: id => rpc(db, 'team_news_read', { p_id: id }),
  // v: the form. v.file = a new picture, v.path = the one it already has (kept unless replaced or removed).
  async save(v, team) {
    let path = v.path || null
    if (v.file) {
      path = `${team}/${globalThis.crypto.randomUUID()}.${EXT[v.file.type]}`
      const { error } = await db.storage.from(BUCKET).upload(path, v.file, { upsert: false, contentType: v.file.type })
      if (error) throw new Error('That picture didn’t upload. Try again.')
    }
    let out
    try {
      out = await rpc(db, 'team_news_save', { p_id: v.id || null, p: { title: v.title, body: v.body, goal: v.goal || '', prize: v.prize, end: v.end || '', picture: path || '', discord: v.discord === true } })
    } catch (e) { if (v.file) drop(db, path); throw e }
    if (v.had && v.had !== path) drop(db, v.had)
    // P1246: recruits see a post only when the leader ticks it
    if (v.recruits != null && (v.recruits || v.id) && (out?.id || v.id)) await rpc(db, 'recruit_news', { p_id: out?.id || v.id, p_on: v.recruits === true })
    return out
  },
  end: id => rpc(db, 'team_news_end', { p_id: id }),
  async remove(id) { drop(db, await rpc(db, 'team_news_delete', { p_id: id })) },
})

export const interviewApi = db => ({
  sheet: app => rpc(db, 'interview_sheet', { p_app: app }),
  answer: (app, question, a) => rpc(db, 'interview_answer', { p_app: app, p_question: question, p_answer: a }),
  list: list => rpc(db, 'interview_questions_save', { p_list: list.map(({ id, q }) => ({ id, q })) }),
})
