import { change } from './scripts/copy/db.mjs'
let good = 0
for (const end = Date.now() + 9 * 60e3; Date.now() < end;) {
  const t = Date.now(); let r; try { [r] = await change(`select count(*) filter (where application_name like 'PostgREST%' and state <> 'idle')::int n from pg_stat_activity`) } catch (e) { r = null }
  const ms = Date.now() - t; console.log(new Date().toLocaleTimeString(), r ? `${ms} ms, ${r.n} asking` : 'no answer'); good = r && ms < 2500 && r.n < 2 ? good + 1 : 0; if (good >= 2) { console.log('CALM'); break }
  await new Promise(k => setTimeout(k, 20e3))
}
process.exit()
