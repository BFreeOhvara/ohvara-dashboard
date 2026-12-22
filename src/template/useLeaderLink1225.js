import { useCallback, useEffect, useState } from 'react'

// The link, who came from one ({ person id: "Nate's link" }), and booked calls to ask about. null until it loads, or when
// the server doesn't have it: then nothing shows.
export function useLeaderLink(api, on = true) {
  const has = on && typeof api?.link === 'function'
  const [link, setLink] = useState(null)
  const load = useCallback(() => (has ? api.link().then(setLink, () => {}) : Promise.resolve()), [api, has])
  useEffect(() => { load() }, [load])
  return { link, setLink, load, api }
}
