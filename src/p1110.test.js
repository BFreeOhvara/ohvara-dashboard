// P1110 — the agent onboarding video: opens by itself once (server-side, per person), phone gets the 9:16 file,
// "Watch the intro" under Help on desktop and phone. node --test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shouldAutoplay, introVideo, loadIntroState, markIntro, CLOSE_DELAY_MS, INTRO_BASE } from './components/agent/intro/introModel.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('opens by itself only for a real agent, switch on, never shown before', () => {
  assert.equal(shouldAutoplay({ live: true, state: { live: true, seen: false } }), true)
  assert.equal(shouldAutoplay({ live: true, state: { live: true, seen: true } }), false, 'second load / other device')
  assert.equal(shouldAutoplay({ live: true, state: { live: false, seen: false } }), false, 'switch off')
  assert.equal(shouldAutoplay({ live: false, state: { live: true, seen: false } }), false, 'the /template preview')
  assert.equal(shouldAutoplay({ live: true, state: null }), false, 'no answer from the server: never')
})

test('phone plays the 9:16 render, desktop the 16:9 one, both from the training bucket', () => {
  const d = introVideo(false), m = introVideo(true)
  assert.equal(d.src, `${INTRO_BASE}agent-intro-v4.mp4`)
  assert.equal(m.src, `${INTRO_BASE}agent-intro-v4-phone.mp4`)
  assert.equal(d.ratio, '16 / 9')
  assert.equal(m.ratio, '9 / 16')
  assert.match(INTRO_BASE, /\/storage\/v1\/object\/public\/training\/agent-intro\/v4\/$/)
})

test('the close button waits a few seconds the first time', () => {
  assert.ok(CLOSE_DELAY_MS >= 3000 && CLOSE_DELAY_MS <= 6000)
})

test('server calls: state read, marks only the three values, errors mean no autoplay', async () => {
  const calls = []
  const ok = { rpc: async (fn, args) => { calls.push([fn, args]); return fn === 'agent_intro_state' ? { data: { live: true, seen: false }, error: null } : { error: null } } }
  assert.deepEqual(await loadIntroState(ok), { live: true, seen: false })
  assert.equal(await markIntro(ok, 'shown'), true)
  assert.equal(await markIntro(ok, 'watched'), true)
  assert.equal(await markIntro(ok, 'existing'), false, 'only the server sets existing')
  assert.deepEqual(calls.slice(1), [['mark_agent_intro', { p_how: 'shown' }], ['mark_agent_intro', { p_how: 'watched' }]])
  const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'function not found' } }) }
  assert.equal(await loadIntroState(missing), null, 'migration not applied yet')
  const throws = { rpc: async () => { throw new Error('offline') } }
  assert.equal(await loadIntroState(throws), null)
  assert.equal(await markIntro(throws, 'closed'), false)
})

test('wired in: the agent shell saves to the server, the preview does not, Help has Watch the intro', () => {
  const shell = read('./template/AgentShell.jsx')
  assert.match(shell, /<IntroProvider live=\{!!account\?\.live\} userId=\{account\?\.live \? account\.id : null\}>/) // P1140: userId for the arrival rules
  const tpl = read('./template/TemplateApp.jsx')
  assert.match(tpl, /<IntroProvider><ShellFrame \/><\/IntroProvider>/, 'preview: no client, so it never opens by itself')
  assert.match(read('./template/TemplateFrame.jsx'), /Watch the intro/)
  assert.match(read('./template/m/AHelp.jsx'), /Watch the intro/)
  const player = read('./components/agent/intro/IntroPlayer.jsx')
  assert.match(player, /playsInline/)
  assert.match(player, /Play with sound/)
  assert.match(player, /markIntro\(client, 'shown'\)/, 'saved as it opens')
  assert.match(player, /const available = !live \|\| state\?\.live === true/, 'real agents see Watch the intro only once the switch is on')
  assert.match(read('./template/TemplateFrame.jsx'), /\{intro\?\.available && </)
  assert.match(read('./template/m/AHelp.jsx'), /\{intro\?\.available && </)
})

test('migration 292: switch off by default, once per person, only moves forward, existing agents skipped', () => {
  const sql = read('../supabase/migrations/292_p1110_agent_intro.sql')
  assert.match(sql, /agent_intro_video_live boolean not null default false/)
  assert.match(sql, /user_id\s+uuid primary key references auth\.users\(id\) on delete cascade/)
  assert.match(sql, /No insert\/update\/delete policies/)
  assert.match(sql, /when \(rank_of ->> excluded\.how\)::int > \(rank_of ->> t\.how\)::int/)
  assert.match(sql, /'existing'\s+from public\.profiles p/)
  assert.match(sql, /revoke all on function public\.mark_agent_intro\(text\) from public, anon/)
})
