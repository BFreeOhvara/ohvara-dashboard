// P1269: the test copy's portal on the web, so the Grok bots can use it like a real person. Vercel's free plan, at an address nobody would
// guess. The address isn't written in this public repo: it's kept on the copy itself (copy.web), and in the vault's "Grok Bots" note.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { COPY, LIVE, change, keys, onlyOnCopy, q } from './db.mjs'
import { putFunctions } from './functions.mjs'

export const FRONT = 'copy-front'
const here = f => readFileSync(new URL(f, import.meta.url), 'utf8')
export const TABLES = `
create table if not exists copy.web (one boolean primary key default true check (one), code text not null, made_at timestamptz not null default now());
create table if not exists copy.news (id bigint generated always as identity primary key, at timestamptz not null default now(), prompt text not null, title text not null, changed text not null, who text not null, steps text not null, should text not null, link text not null,
  tester_at timestamptz, tester_said text, checker_at timestamptz, checker_said text);
alter table copy.web enable row level security; alter table copy.news enable row level security;
grant select on copy.web to service_role; grant select, update on copy.news to service_role;`

// The bar on every page. It takes no taps except on its own link, so it's never in the way of a button.
const BAR = `<style>#copy-bar{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;background:#8a4b00;color:#fff;font:600 11px/18px system-ui,sans-serif;padding:0 10px;border-radius:0 0 8px 8px;white-space:nowrap;pointer-events:none}#copy-bar a{color:#fff;pointer-events:auto}@media print{#copy-bar{display:none}}</style><div id="copy-bar" role="note">Test copy, made-up people. <a href="/copy">Be someone else</a></div>`

// What the browser may talk to: this site and the copy's own database. Anything else, live above all, is refused by the browser itself.
const wall = host => [`default-src 'self' data: blob:`, `connect-src 'self' data: blob: https://${host} wss://${host}`, `script-src 'self' 'unsafe-inline'`, `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src 'self' data: https://fonts.gstatic.com`,
  `img-src 'self' data: blob: https://${host}`, `media-src 'self' data: blob: https://${host}`, `frame-src 'self' blob:`, `form-action 'self'`, `base-uri 'self'`, `object-src 'none'`, `frame-ancestors 'none'`].join('; ')

// Turns a portal built for the copy (npm run copy -- portal) into the site that goes up. Stops if anything in it still points at live.
export function dress(dir, { url, anon, code }, config = JSON.parse(readFileSync('vercel.json', 'utf8'))) {
  onlyOnCopy('The test copy on the web', url, anon)
  const page = join(dir, 'index.html'), html = readFileSync(page, 'utf8')
  if (html.includes(LIVE)) throw new Error('The built portal still points at live. Run npm run copy -- portal first.')
  if (!html.includes('id="copy-bar"')) writeFileSync(page, html.replace('<head>', '<head><meta name="robots" content="noindex, nofollow">').replace(/<body([^>]*)>/, `<body$1>${BAR}`))
  const join_ = join(dir, 'join.html'); if (existsSync(join_)) { const s = readFileSync(join_, 'utf8'); if (!s.includes('id="copy-bar"')) writeFileSync(join_, s.replace(/<body([^>]*)>/, `<body$1>${BAR}`)) }
  writeFileSync(join(dir, 'copy.html'), here('./front/index.html').replace('__URL__', url).replace('__ANON__', anon).replace('__CODE__', code).replace('__REF__', COPY))
  const all = { source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }, { key: 'Content-Security-Policy', value: wall(new URL(url).host) }, { key: 'Referrer-Policy', value: 'no-referrer' }] }
  writeFileSync(join(dir, 'vercel.json'), JSON.stringify({ framework: null, buildCommand: null, installCommand: null, outputDirectory: '.', git: { deploymentEnabled: false }, rewrites: [{ source: '/copy', destination: '/copy.html' }, ...config.rewrites], headers: [...config.headers, all] }, null, 1))
}

const vercel = (args, cwd) => { const r = spawnSync('npx', ['--yes', 'vercel', ...args], { cwd, shell: true, encoding: 'utf8', timeout: 9 * 60e3 }); if (r.status) throw new Error(`Vercel said no: ${(r.stderr || r.stdout || '').trim().slice(-600)}`); return r.stdout.trim() }
const code = async () => (await change(`${TABLES} insert into copy.web (code) values (${q(randomBytes(8).toString('hex'))}) on conflict do nothing; notify pgrst, 'reload schema'; select code from copy.web`))[0].code
export const address = async () => `https://ohvara-copy-${await code()}.vercel.app/copy`

// Builds are the slow part, so this takes the one in dist-copy. Only what's already in master goes up, unless you say --anyway.
export async function putWeb({ anyway = false, say = console.log } = {}) {
  if (!existsSync('dist-copy/index.html')) throw new Error('Build the portal first: npm run copy -- portal')
  const git = (...a) => spawnSync('git', a, { encoding: 'utf8' })
  git('fetch', '-q', 'origin', 'master')
  if (!anyway && (git('merge-base', '--is-ancestor', 'HEAD', 'origin/master').status || git('diff', '--quiet', 'HEAD', '--', 'src', 'public', 'index.html').status)) throw new Error("This folder holds work that isn't in master yet. The bots test what shipped, so merge first (or add --anyway).")
  const k = await keys(), c = await code(), name = `ohvara-copy-${c}`, dir = mkdtempSync(join(tmpdir(), 'copy-web-'))
  try {
    cpSync('dist-copy', dir, { recursive: true, filter: f => !/[\\/](ota|\.well-known)$/.test(f) }); dress(dir, { url: k.url, anon: k.anon, code: c })
    await putFunctions({ names: [FRONT], own: new URL('./front/', import.meta.url), open: true, say })
    vercel(['link', '--yes', '--project', name], dir)
    vercel(['deploy', '--prod', '--yes'], dir)
  } finally { try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }) } catch { /* Windows still holds it: it's in the temp folder, not worth failing over */ } }
  const web = `https://${name}.vercel.app`, r = await fetch(`${web}/copy`), t = await r.text()
  if (!r.ok || !t.includes('Ohvara test copy')) throw new Error(`It went up, but the front page answers ${r.status}. Look at the project ${name} on Vercel.`)
  say(`The test copy is on the web: ${web}/copy`)
}

// ── What's new ── each shipped prompt adds its own lines, and each bot ticks what it did.
const NEED = ['prompt', 'title', 'changed', 'who', 'steps', 'should', 'link']
export function readNews(text) {
  const list = [JSON.parse(text)].flat()
  for (const n of list) {
    const gone = NEED.filter(k => !String(n?.[k] ?? '').trim()); if (gone.length) throw new Error(`"${n?.title || 'One of them'}" has no ${gone.join(', ')}. Each needs: ${NEED.join(', ')}`)
    if (!/^https:\/\/github\.com\/BFreeOhvara\/[\w-]+\/(commit|compare|pull)\//.test(n.link)) throw new Error(`"${n.title}": link is the change in the code, https://github.com/BFreeOhvara/ohvara-dashboard/commit/...`)
  }
  return list
}
export const addNews = async text => { const list = readNews(text); await change(`${TABLES} insert into copy.news (${NEED.join(', ')}) values ${list.map(n => `(${NEED.map(k => q(String(n[k]).slice(0, 1500))).join(', ')})`).join(', ')}; select 1 as ok`); return list.length }
export const listNews = () => change(`${TABLES} select id, prompt, title, to_char(at at time zone 'America/Chicago', 'Mon FMDD') as day, tester_at is not null as tester, checker_at is not null as checker, tester_said, checker_said from copy.news order by id desc limit 40`)
export const dropNews = id => change(`delete from copy.news where id = ${Number(id) || 0}; select 1 as ok`)
