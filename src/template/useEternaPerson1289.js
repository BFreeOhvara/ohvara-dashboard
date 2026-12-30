import { useCallback, useEffect, useState } from 'react'

// P1289: everything Eterna has for one person: contracts, calls, every policy. Read when their page is opened, never with the list.
export function useEternaPerson(api, id, on) {
  const [s, setS] = useState({ id: null, d: null, err: false })
  const load = useCallback(() => (api?.eterna && id ? api.eterna.person(id).then(d => setS({ id, d, err: false }), () => setS({ id, d: null, err: true })) : Promise.resolve()), [api, id])
  useEffect(() => { if (on) load() }, [on, load])
  return { d: s.id === id ? s.d : null, err: s.id === id && s.err, load }
}
