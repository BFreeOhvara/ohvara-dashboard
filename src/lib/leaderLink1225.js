// P1225 — a Team Leader's own sign-up link on the Saint Imperial site: saintimperialgroup.com/join/nate. Pure helpers.
export const JOIN_SITE = 'https://saintimperialgroup.com'
export const leaderUrl = slug => `${JOIN_SITE}/join/${slug}`
export const shortUrl = slug => leaderUrl(slug).replace(/^https:\/\//, '')
// "Tue, Dec 23 at 2:30 PM" on the viewer's clock.
export const askWhen = at => {
  const d = new Date(at)
  return `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}
export const shareWords = slug => ({ title: 'Saint Imperial Group', text: 'Sign up here so I have your info. It takes about a minute:', url: leaderUrl(slug) })
