import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { X, Play } from 'lucide-react'
import { CLOSE_DELAY_MS, introVideo, loadIntroState, markIntro, shouldAutoplay } from './introModel'
import { usePhone } from '../../../template/m/phone'
import { supabase } from '../../../lib/supabase'
import { arrivalOf } from '../../shared/arrivalLive'
import './introPlayer.css'

// P1110 — the agent onboarding video. Opens full screen by itself once (first portal load after the account is made,
// switch agent_intro_video_live on; the server remembers per person, not per device), and from Help any time.
// `live` is a real signed-in agent (reads and saves on the server); the /template preview passes nothing (never opens by
// itself, nothing saved). Lives outside src/template because it talks to the server (templateScan.test.js).
// P1140: on a phone's web browser it waits for the app. Not on the visit where the Get the app sheet opened; on a later
// phone-browser visit only if they still haven't opened the app. The sheet never marks the video seen.
const Ctx = createContext(null)
export const useIntro = () => useContext(Ctx)

export function IntroProvider({ live = false, userId = null, children }) {
  const client = live ? supabase : null
  const [show, setShow] = useState(null) // null | { auto: boolean }
  const [state, setState] = useState(null) // { live, seen } from the server, real accounts only
  const ask = useRef(null) // one read per mount (React's dev double-run reuses it)
  useEffect(() => {
    if (!live || !client) return undefined
    if (!ask.current) ask.current = loadIntroState(client)
    let gone = false
    ask.current.then(async st => {
      if (gone) return
      setState(st)
      if (!shouldAutoplay({ live, state: st })) return
      const arrival = userId ? await arrivalOf(userId) : null
      if (gone || arrival?.intro === false) return
      setShow({ auto: true })
      markIntro(client, 'shown') // saved as it opens, so a reload or another device never opens it again
    })
    return () => { gone = true }
  }, [live, client, userId])
  const open = useCallback(() => setShow({ auto: false }), [])
  // Help's "Watch the intro": always in the preview; for real agents only once the switch is on (nothing Brayden has
  // not approved reaches an agent).
  const available = !live || state?.live === true
  const value = useMemo(() => ({ open, available }), [open, available])
  const done = useCallback(how => { if (live && client) markIntro(client, how); setShow(null) }, [live, client])
  return (
    <Ctx.Provider value={value}>
      {children}
      {show && <IntroPlayer auto={show.auto} onDone={done} />}
    </Ctx.Provider>
  )
}

export function IntroPlayer({ auto, onDone }) {
  const phone = usePhone()
  const v = useMemo(() => introVideo(phone), [phone])
  const ref = useRef(null)
  const closeRef = useRef(null)
  const [canClose, setCanClose] = useState(!auto)
  const [needTap, setNeedTap] = useState(false)
  const [ended, setEnded] = useState(false)
  useEffect(() => {
    if (canClose) return undefined
    const t = setTimeout(() => setCanClose(true), CLOSE_DELAY_MS)
    return () => clearTimeout(t)
  }, [canClose])
  useEffect(() => { if (canClose && !needTap) closeRef.current?.focus() }, [canClose, needTap])
  // Try with sound; where the browser blocks that, show a big Play and start on the tap (with sound).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.muted = false
    const p = el.play()
    if (p && p.catch) p.catch(() => setNeedTap(true))
  }, [v.src])
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  const close = useCallback(() => onDone(ended ? 'watched' : 'closed'), [onDone, ended])
  useEffect(() => {
    const k = e => { if (e.key === 'Escape' && canClose) close() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [canClose, close])
  const tap = () => {
    const el = ref.current
    if (!el) return
    el.muted = false
    el.play().then(() => setNeedTap(false)).catch(() => {})
  }
  return (
    <div className={`ai-intro${phone ? ' is-phone' : ''}`} role="dialog" aria-modal="true" aria-label="Welcome to Ohvara video">
      <div className="ai-intro-frame" style={{ aspectRatio: v.ratio }}>
        <video
          ref={ref}
          className="ai-intro-video"
          src={v.src}
          poster={v.poster}
          playsInline
          preload="auto"
          controls={!needTap}
          controlsList="nodownload noplaybackrate"
          disablePictureInPicture
          onEnded={() => { setEnded(true); setCanClose(true) }}
        />
        {needTap && (
          <button type="button" className="ai-intro-tap" onClick={tap}>
            <span className="ai-intro-tap-ic" aria-hidden="true"><Play size={30} /></span>
            <b>Play with sound</b>
          </button>
        )}
        {ended && <button type="button" className="ai-intro-go" onClick={close}>Get started</button>}
      </div>
      {canClose && (
        <button ref={closeRef} type="button" className="ai-intro-x" aria-label="Close the video" onClick={close}><X size={22} aria-hidden="true" /></button>
      )}
    </div>
  )
}
