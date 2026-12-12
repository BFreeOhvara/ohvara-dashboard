// P1151 — a signed-out page left open across a deploy keeps running the old build. One from before the bot-check
// site key (Dec 9) sends sign-ins with no token, and Supabase refuses them. reloadIfStale() moves a website tab onto
// the live build (cache-busted, once per build: chunkReload's guard). The phone app updates over the air instead.
import { newerBuildLive, reloadOnceFor } from './chunkReload'
import { isNativeApp } from './native'

let asking = null
export function reloadIfStale() {
  if (isNativeApp()) return Promise.resolve(false)
  if (!asking) {
    asking = newerBuildLive()
      .then(newer => (newer ? reloadOnceFor() : false))
      .catch(() => false)
      .finally(() => { asking = null })
  }
  return asking
}
