// P1221 — "already have the app? it opens": iOS Universal Links + Android App Links for portal.ohvara.com.
// Only the two doors ohvara.com sends people through (Log in = /login, Get started = /signup) open the app; every
// other portal link (password reset, invites, Stripe returns, email links) stays in the browser.
// The build writes dist/.well-known/apple-app-site-association and assetlinks.json ONLY once the two store values
// below are filled in; until then nothing is written (the portal behaves exactly as before).
// The phone app also needs its side: ios/App/App/App.entitlements (applinks:portal.ohvara.com) and the App Link
// intent filter in android/app/src/main/AndroidManifest.xml. Those reach phones with the next store build.
export const APP_LINKS = {
  // Apple Developer → Membership details → Team ID (10 letters/digits). Not a secret: every AASA file shows it.
  appleTeamId: null,
  bundleId: 'com.ohvara.portal',
  androidPackage: 'com.ohvara.portal',
  // Play Console → Test and release → App integrity → App signing: "App signing key certificate" SHA-256
  // (AA:BB:…, 32 pairs). Add the upload key's SHA-256 too so testers' sideloaded builds verify.
  androidSha256: [],
  paths: ['/login', '/signup'],
}

const TEAM = /^[A-Z0-9]{10}$/
const SHA = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/

export function aasa(c = APP_LINKS) {
  if (!TEAM.test(c.appleTeamId || '')) return null
  const appID = `${c.appleTeamId}.${c.bundleId}`
  return {
    applinks: {
      apps: [], // iOS 12 and older need the key
      details: [{ appIDs: [appID], appID, paths: c.paths, components: c.paths.map(p => ({ '/': p })) }],
    },
  }
}

export function assetLinks(c = APP_LINKS) {
  const prints = (c.androidSha256 || []).filter(x => SHA.test(x))
  if (!prints.length) return null
  return [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: c.androidPackage, sha256_cert_fingerprints: prints } }]
}

export function appLinks(c = APP_LINKS) {
  return {
    name: 'ohvara-app-links',
    apply: 'build',
    generateBundle() {
      const a = aasa(c)
      if (a) this.emitFile({ type: 'asset', fileName: '.well-known/apple-app-site-association', source: JSON.stringify(a) })
      const g = assetLinks(c)
      if (g) this.emitFile({ type: 'asset', fileName: '.well-known/assetlinks.json', source: JSON.stringify(g) })
    },
  }
}
