// P1010: writes public/intro.js from scripts/p1010-intro.src.js with the mark's paths from src/lib/brandMark.js
// (P1167: the clean mark, made by scripts/p1167/clean_mark.py from ohvara-site/_src/mark.json).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const brand = fs.readFileSync(path.resolve(here, '../src/lib/brandMark.js'), 'utf8')
const pick = name => brand.match(new RegExp(`export const ${name} = '([^']+)'`))[1]
const mark = { front: pick('MARK_FRONT'), back: pick('MARK_BACK') }
const take = (process.argv[2] || '').toUpperCase()
// The first app builds with the navy splash (P1010). Until they exist, 0 keeps the intro off everywhere.
const MIN = JSON.parse(fs.readFileSync(path.resolve(here, '../package.json'), 'utf8')).ohvara.introMinNativeBuild || { ios: 0, android: 0 }
let src = fs.readFileSync(path.join(here, 'p1010-intro.src.js'), 'utf8')
  .replace('__FRONT__', mark.front).replace('__BACK__', mark.back)
  .replace('__MIN_IOS__', MIN.ios || 'Infinity').replace('__MIN_ANDROID__', MIN.android || 'Infinity')
if (take) src = src.replace(/var TAKE = '[ABC]'/, `var TAKE = '${take}'`)
fs.writeFileSync(path.resolve(here, '../public/intro.js'), src)
console.log('public/intro.js', src.length, 'bytes', take ? `take ${take}` : '')
