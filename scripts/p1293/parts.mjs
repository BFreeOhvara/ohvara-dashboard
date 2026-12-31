// P1293 — runs today.mjs in parts, a few next to each other, so the whole portal gets clicked through for everybody. Out: one file per part.
//   node scripts/p1293/parts.mjs <http://localhost:5301> <out folder> [agent,leader,recruit] [desk,phone]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const [, , BASE, OUT, WHO = 'agent,leader,recruit', ON = 'desk,phone'] = process.argv
const PARTS = { home: '/', leads: '/leads', clients: '/clients', days: '/calendar,/activity,/calls,/messages', pay: '/pay,/carriers', team: '/team', billing: '/billing', settings: '/settings', more: '/submit,/request-service,/more,/dialer' }
mkdirSync(OUT, { recursive: true })
const ONLY = process.env.PARTS?.split(',')   // PARTS=leads,clients runs just those
const todo = WHO.split(',').flatMap(who => ON.split(',').flatMap(on => (who === 'recruit' ? [[who, on, 'all', null]] : Object.entries(PARTS).filter(([k]) => !ONLY || ONLY.includes(k)).map(([k, only]) => [who, on, k, only]))))
await Promise.all(Array.from({ length: Number(process.env.SIDE || 3) }, async () => {
  let x
  while ((x = todo.shift())) {
    const [who, on, part, only] = x
    await new Promise(done => { const c = spawn(process.execPath, ['scripts/p1293/today.mjs', BASE, who, on, `${OUT}/${who}-${on}-${part}.json`], { env: { ...process.env, ...(only ? { ONLY: only } : {}), N: process.env.N || '3', SECONDS: process.env.SECONDS || '75' }, stdio: 'inherit' }); c.on('exit', done) })
  }
}))
