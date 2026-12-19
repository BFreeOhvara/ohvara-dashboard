import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { aasa, assetLinks, APP_LINKS } from '../scripts/vite-app-links.mjs'
import { isInAppBrowser } from './lib/platform.js'
import { PHONE_TITLE, OTHER_PHONE, IN_APP_HELP } from './lib/appStores.js'

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('app-link files: nothing written until the store values are in, then only /login and /signup', () => {
  assert.equal(aasa({ ...APP_LINKS, appleTeamId: null }), null)
  assert.equal(assetLinks({ ...APP_LINKS, androidSha256: [] }), null)
  assert.equal(assetLinks({ ...APP_LINKS, androidSha256: ['nope'] }), null)
  const a = aasa({ ...APP_LINKS, appleTeamId: 'AB12CD34EF' })
  assert.deepEqual(a.applinks.details[0].appIDs, ['AB12CD34EF.com.ohvara.portal'])
  assert.deepEqual(a.applinks.details[0].components, [{ '/': '/login' }, { '/': '/signup' }])
  const sha = Array.from({ length: 32 }, () => 'AB').join(':')
  const g = assetLinks({ ...APP_LINKS, androidSha256: [sha] })
  assert.equal(g[0].target.package_name, 'com.ohvara.portal')
  assert.deepEqual(g[0].target.sha256_cert_fingerprints, [sha])
  assert.deepEqual(APP_LINKS.paths, ['/login', '/signup'], 'reset, invite and email links must stay in the browser')
})

test('the phone app claims portal.ohvara.com /login and /signup only', () => {
  assert.match(read('ios/App/App/App.entitlements'), /<string>applinks:portal\.ohvara\.com<\/string>/)
  const m = read('android/app/src/main/AndroidManifest.xml')
  assert.match(m, /android:autoVerify="true"/)
  assert.deepEqual([...m.matchAll(/android:host="portal\.ohvara\.com" android:path="([^"]+)"/g)].map(x => x[1]), ['/login', '/signup'])
  assert.match(read('vercel.json'), /"source": "\/\.well-known\/apple-app-site-association"/)
})

test('in-app browsers are spotted; normal phone browsers are not', () => {
  assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 360.0.0.0'), true)
  assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/490.0]'), true)
  assert.equal(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0;]'), true)
  assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), false)
  assert.equal(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'), false)
})

test('the phone pop-up: its title, the other-phone switch, the in-app help, no QR', () => {
  assert.equal(PHONE_TITLE, 'Get the Ohvara app')
  assert.deepEqual(Object.keys(OTHER_PHONE), ['ios', 'android'])
  assert.match(IN_APP_HELP.ios, /Safari/)
  assert.match(IN_APP_HELP.android, /Chrome/)
  const f = read('src/template/TemplateFrame.jsx')
  const app = f.slice(f.indexOf('export function GetApp('), f.indexOf('// Help and support: where to ask'))
  const phonePart = app.slice(app.indexOf('{phone ? (<>'), app.indexOf(') : (<>'))
  assert.doesNotMatch(phonePart, /fx-app-qr|<Seg/)
  assert.match(app, /title=\{phone \? PHONE_TITLE : 'Get the phone app'\}/)
})

test('a phone browser never auto-plays the onboarding video; the pop-up is mounted in every portal', () => {
  for (const f of ['src/template/AgentShell.jsx', 'src/fulshell/FulfillShell.jsx', 'src/adminshell/AdminShell.jsx']) assert.match(read(f), /<ArrivalGetApp account=\{account\} \/>/)
  assert.match(read('src/components/shared/arrivalLive.js'), /SIGNED_OUT/)
})
