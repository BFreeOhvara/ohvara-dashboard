// P1246 — a throwaway Ohvara for the recruit portal's tests: every migration replayed in memory (like run-sql-tests.mjs), a stand-in
// for the sign-in server, and the real recruit-path rules. Nothing touches live and no email leaves: they land in `mails`.
import { randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle, sweep, makeAccount } from '../supabase/functions/recruit-path/core.js'

export const TEAM = 'c1246000-0000-4000-8000-000000000001', CASEY = 'a1246000-0000-4000-8000-00000000000a', AGENT = 'a1246000-0000-4000-8000-00000000000b'
const b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url')
export const readJwt = t => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()) } catch { return null } }

// before = the name of a migration it stops short of: run ship() when the people who were there already are set up.
export async function stage({ site, before = null }) {
  const db = await PGlite.create({ extensions: EXTENSIONS })
  const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
  await db.exec(SUPABASE_STANDIN)
  const rep = await replay(db, available, { skip: f => !!before && f >= before }); if (rep.failures.length) throw new Error(`migrations: ${rep.failures.map(f => f.file).join()}`)
  let line = Promise.resolve()
  const one = f => (line = line.then(f, f))
  const sql = (q, a) => one(() => db.query(q, a)).then(r => r.rows)
  await db.exec(`set search_path = public, extensions;
    insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
      ('00000000-0000-0000-0000-000000000000', '${CASEY}', 'authenticated', 'authenticated', 'casey@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Casey Rivers"}', now(), now()),
      ('00000000-0000-0000-0000-000000000000', '${AGENT}', 'authenticated', 'authenticated', 'ben@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Ben Agent"}', now(), now());
    update public.profiles set terms_accepted_at = now() where id in ('${CASEY}', '${AGENT}');
    insert into public.agent_team_settings (id) values (true) on conflict do nothing;
    insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values ('${TEAM}', 'Saint Test', '${CASEY}', '${CASEY}', 'house', 'active', true);
    select public.agent_team_put('${CASEY}', '${TEAM}', 'leader', '${CASEY}'); select public.agent_team_put('${AGENT}', '${TEAM}', 'admin', '${CASEY}');
    insert into public.team_tracker_settings (team_id, paths_on) values ('${TEAM}', true) on conflict (team_id) do update set paths_on = true;`)

  // What PostgREST does: the token's role, then the guard, then the one call. A refusal comes back the way it does live.
  const rpc = (claims, fn, args = {}) => one(() => db.transaction(async tx => {
    await tx.query("select set_config('role', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.path', $3, true)", [claims?.role || 'anon', claims ? JSON.stringify(claims) : '', `/rpc/${fn}`])
    if (claims?.role !== 'service_role') await tx.query('select public.session_guard()')
    const k = Object.keys(args), set = (await tx.query('select proretset r from pg_proc where proname = $1 limit 1', [fn])).rows[0]?.r
    const rows = (await tx.query(set ? `select * from public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')})` : `select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => (args[x] && typeof args[x] === 'object' && !Array.isArray(args[x]) ? JSON.stringify(args[x]) : args[x])))).rows
    return set ? rows : rows[0].r
  })).catch(e => { throw Object.assign(new Error(e.message), { code: e.code, hint: e.hint, shown: e.code === 'P0001' || e.code === '42501' }) })
  const admin = (fn, args) => rpc({ role: 'service_role' }, fn, args)

  // The sign-in server.
  const codes = new Map(), mails = [], files = new Map(), S = { mailDown: false }
  const session = async (uid, again = null) => { // again = the same sign-in, refreshed: it says the role as it is now
    const [u] = await sql('select id, email, role from auth.users where id = $1', [uid]), sid = again || randomUUID(), now = Math.floor(Date.now() / 1000)
    if (!again) await sql('insert into auth.sessions (id, user_id, created_at) values ($1, $2, now())', [sid, uid])
    const claims = { sub: uid, role: u.role, email: u.email, session_id: sid, aud: 'authenticated', aal: 'aal1', iat: now, exp: now + 3600 * 24 * 60 }
    return { access_token: `${b64({ alg: 'none' })}.${b64(claims)}.x`, refresh_token: sid, token_type: 'bearer', expires_in: 3600 * 24 * 60, expires_at: claims.exp, user: { id: uid, email: u.email, role: u.role, aud: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [] } }
  }
  const verify = async code => { const email = codes.get(code); codes.delete(code); if (!email) return null; const [u] = await sql('select id from auth.users where email = $1', [email]); return session(u.id) }
  const refresh = async sid => { const [x] = await sql('select user_id from auth.sessions where id::text = $1', [sid]); return x ? session(x.user_id, sid) : null }
  const account = {
    // Like the real sign-in server: the role in app_metadata is NOT on the row while the sign-up check runs (it lands right after), so
    // only the pending_signups row recruit-path writes can let them in. The first stage put it on the row and hid a real failure.
    create: email => makeAccount({
      from: table => ({
        upsert: async r => sql(`insert into public.${table} (email, role, created_at) values ($1, $2, $3) on conflict (email) do update set role = excluded.role, created_at = excluded.created_at`, [r.email, r.role, r.created_at]).then(() => ({ error: null }), error => ({ error })),
        delete: () => ({ eq: async (_, v) => sql(`delete from public.${table} where email = $1`, [v]) }),
      }),
      auth: { admin: { createUser: async u => {
        const id = randomUUID()
        try { await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', $2, $3, '{}', '{}', now(), now())`, [id, u.role, u.email]) } catch { return { data: null, error: new Error('Database error creating new user') } }
        await sql(`update auth.users set encrypted_password = 'random-' || gen_random_uuid() where id = $1`, [id])   // the real one makes up a password nobody knows
        await sql(`update auth.users set raw_app_meta_data = $2, role = 'authenticated' where id = $1`, [id, JSON.stringify({ provider: 'email', ...u.app_metadata })])
        return { data: { user: { id } }, error: null }
      } } },
    }, email),
    email: async id => (await sql('select email from auth.users where id = $1', [id]))[0].email,
    setEmail: async (id, email) => { await sql('update auth.users set email = $2 where id = $1', [id, email]); await sql('update public.profiles set email = $2 where id = $1', [id, email]) },
    // soft, like the real one: the row stays, scrambled, and the email is free
    remove: async id => { await sql(`update auth.users set email = 'gone-' || id, encrypted_password = '', deleted_at = now() where id = $1`, [id]) },
    code: async email => { const c = randomUUID().replaceAll('-', ''); codes.set(c, email); return c },
  }
  const password = (uid, p) => sql('update auth.users set encrypted_password = $2 where id = $1', [uid, `picked ${p}`])
  const deps = claims => ({
    admin, account, user: async () => (claims?.sub ? { id: claims.sub, rpc: (fn, a) => rpc(claims, fn, a) } : null),
    send: async m => { if (S.mailDown) return false; mails.push({ ...m, at: new Date() }); return true },
    upload: async path => ({ path, url: `${site}/up/${encodeURIComponent(path)}` }), removeFiles: async paths => { for (const p of paths) files.delete(p); await sql(`delete from storage.objects where bucket_id = 'recruit-files' and name = any($1)`, [paths]) }, sign: async p => `${site}/down/${encodeURIComponent(p)}`,
    over: async () => false, isCron: async () => true, site, fn: `${site}/functions/v1/recruit-path`, log: m => { throw new Error(`log: ${m}`) },
  })
  const fn = async (claims, body) => {
    try { return await handle(deps(claims), body, 'ip') } catch (e) { return { status: 400, body: { error: e.shown ? e.message : `HIDDEN ${e.message}`, code: e.hint } } }
  }
  // the same shape as the browser's supabase client, for the parts that run without a browser
  const client = (s = null) => ({ session: s,
    rpc: async (f, a) => { try { return { data: await rpc(s && readJwt(s.access_token), f, a), error: null } } catch (e) { return { data: null, error: { message: e.message, hint: e.hint, code: e.code } } } },
    functions: { invoke: async (_, { body }) => { const r = await fn(s && readJwt(s.access_token), body); return r.status === 200 ? { data: r.body, error: null } : { data: null, error: { message: 'non-2xx', context: { json: async () => r.body } } } } },
    auth: { verifyOtp: async ({ token_hash }) => { s = await verify(token_hash); return { error: s ? null : { message: 'expired' } } }, updateUser: async () => ({ error: null }) },
  })
  const ship = async () => { for (const f of readdirSync('supabase/migrations').filter(f => before && f >= before).sort()) await one(() => db.exec(readFileSync(`supabase/migrations/${f}`, 'utf8').replace(/\r\n/g, '\n'))) }
  return { ship, db, sql, password, rpc, admin, fn, client, session, refresh, verify, mails, files, S, sweep: now => sweep(deps(null), now), linkIn: m => /#([0-9a-f]{64})/.exec(m.text)[1] }
}
