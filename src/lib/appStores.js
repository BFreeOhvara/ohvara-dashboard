import QRCode from 'qrcode'

// Prompt 834 — the agent shell's "Get the phone app" drawer reads its store names and QR from here, so the
// sample-only template folder holds no brand names or raw colours (src/templateScan.test.js). Same stores and
// QR look as the portal's GetAppModal (P775).
// P1177: the computer pop-up is a two-way iPhone / Android switch, and each has its own QR code (the App Store listing;
// the website's join-and-install page). `scan` is the line under the code.
export const STORES = [
  { key: 'ios', label: 'App Store', sub: 'iPhone', scan: 'Scan with your iPhone camera to open the App Store' },
  { key: 'android', label: 'Google Play', sub: 'Android', scan: 'Scan with your Android camera to join and install' },
]
export const STORES_SOON = 'Coming soon to the App Store and Google Play.'
// P1221: the phone pop-up's title and its "Not your phone?" switch (iPhone <-> Android).
export const PHONE_TITLE = 'Get the Ohvara app'
export const OTHER_PHONE = { ios: 'Not an iPhone? Get the Android app', android: 'On an iPhone? Get it on the App Store' }
// A phone app's built-in browser (Instagram, Facebook, ...) may not open the store: say how to get out of it.
export const IN_APP_HELP = { ios: 'Button not opening? Tap ••• or the share icon, then Open in Safari.', android: 'Button not opening? Tap ⋮, then Open in Chrome.' }

// The QR must stay dark-on-light in both themes so every phone camera reads it.
export const appQr = (link, width = 400) => QRCode.toDataURL(link, { width, margin: 1, color: { dark: '#080810', light: '#FFFFFF' } })
