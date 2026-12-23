// P1224 — copies Athena's rules from src/lib to supabase/functions/_shared (edge functions can't import from src).
// npm run sync:athena after changing one; src/p1224.test.js fails when they differ.
import { copyFileSync } from 'node:fs'
export const SHARED = ['tracker1223.js', 'athena1224.js', 'athenaWho1224.js', 'athenaTools1224.js', 'athenaRun1224.js', 'athenaCall1228.js', 'trackerNotes1233.js', 'path1234.js', 'pathMails1234.js', 'usStates.js', 'states1234.js']
if (process.argv[1]?.endsWith('sync-athena.mjs')) for (const f of SHARED) copyFileSync(`src/lib/${f}`, `supabase/functions/_shared/${f}`)
