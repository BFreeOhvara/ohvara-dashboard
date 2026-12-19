// P1110 — the agent onboarding video: which file to play, when it opens by itself, and the server calls.
// No imports on purpose (runs under node --test); the Supabase client is passed in.

// The two renders live in the public "training" bucket (ohvara-reels/training-video). P1220 (Brayden's OK Dec 19): v5,
// lessons agent-intro-v5 + agent-intro-v5-phone (own leads + the Dialer). v4 and older stay in the bucket as fallbacks.
export const INTRO_BASE = 'https://jjextitmbptoaolacocs.supabase.co/storage/v1/object/public/training/agent-intro/v5/'
export const INTRO_FILES = {
  desktop: { src: 'agent-intro-v5.mp4', poster: 'agent-intro-v5-poster.jpg', ratio: '16 / 9' },
  phone: { src: 'agent-intro-v5-phone.mp4', poster: 'agent-intro-v5-phone-poster.jpg', ratio: '9 / 16' },
}
export const introVideo = phone => {
  const f = phone ? INTRO_FILES.phone : INTRO_FILES.desktop
  return { src: INTRO_BASE + f.src, poster: INTRO_BASE + f.poster, ratio: f.ratio, variant: phone ? 'phone' : 'desktop' }
}

// The first time it opens by itself the close button waits this long (Brayden: after a few seconds).
export const CLOSE_DELAY_MS = 4000

// Opens by itself only for a real signed-in agent, with the switch on, who has never had it open (on any device).
// A missing answer (switch column or function not there yet, offline) means: do not open.
export function shouldAutoplay({ live, state }) {
  if (!live || !state) return false
  return state.live === true && state.seen === false
}

// Server: agent_intro_state() -> { live, seen }  (migration 292). Errors -> null (never autoplay on doubt).
export async function loadIntroState(supabase) {
  try {
    const { data, error } = await supabase.rpc('agent_intro_state')
    if (error || !data || typeof data !== 'object') return null
    return { live: data.live === true, seen: data.seen === true }
  } catch { return null }
}

// how: 'shown' (it opened by itself), 'closed', 'watched' (played to the end). The server only moves forward.
export async function markIntro(supabase, how) {
  if (!['shown', 'closed', 'watched'].includes(how)) return false
  try {
    const { error } = await supabase.rpc('mark_agent_intro', { p_how: how })
    return !error
  } catch { return false }
}
