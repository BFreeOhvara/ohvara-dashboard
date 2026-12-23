import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import { teamApi } from '../lib/team1120.js'
import { wallOf } from '../lib/agentReal.js'
import { byDay, fromServer } from '../lib/activity1231.js'

// P1231 — the Activity list on real data: activity_feed and its helpers (migration 367), which decide what the
// signed-in person may see. scope only draws. Same shape as the sample in template/useActivity1231.js.
const PAGE = 40
const NONE = []
const rpc = async (fn, args) => { const { data, error } = await supabase.rpc(fn, args); if (error) throw error; return data }
const FRESH = { staleTime: 15000 }

export function useActivityReal1231({ scope, who, group, from, day, on, tz, me }) {
  const qc = useQueryClient()
  const person = who === 'me' ? me : who
  const view = useQuery({ queryKey: ['p1231', 'view', me], enabled: on, staleTime: 300000, queryFn: () => rpc('activity_view') })
  const feed = useInfiniteQuery({
    queryKey: ['p1231', 'feed', me, from, person, group], enabled: on, ...FRESH, initialPageParam: null,
    queryFn: ({ pageParam: c }) => rpc('activity_feed', { p_day: from, p_before: c?.at || null, p_before_id: c?.id || null, p_who: person || null, p_group: group || null, p_limit: PAGE }),
    getNextPageParam: p => (p?.more && p.rows.length ? { at: p.rows.at(-1).at, id: p.rows.at(-1).id } : undefined),
  })
  const counts = useQuery({ queryKey: ['p1231', 'day', me, day, person], enabled: on, ...FRESH, placeholderData: p => p, queryFn: () => rpc('activity_day', { p_day: day, p_who: person || null }) })
  const rows = useMemo(() => (feed.data?.pages || NONE).flatMap(p => p.rows).map(r => fromServer(r, { tz, me, scope, wallOf })), [feed.data, tz, me, scope])
  const { fetchNextPage, hasNextPage, isFetching } = feed
  const busy = useRef(false)
  useEffect(() => { busy.current = isFetching }, [isFetching])
  // a new `more` after each page, so the end of the list asks again when it is still in view
  const more = useCallback(() => { if (rows.length && !busy.current) fetchNextPage() }, [fetchNextPage, rows.length])
  return {
    days: useMemo(() => byDay(rows, true), [rows]), people: view.data?.people || NONE, athena: !!view.data?.athena, ai: view.data?.ai,
    more, hasMore: hasNextPage, loading: on && feed.isPending, failed: feed.isFetchNextPageError, error: feed.isError && !rows.length ? feed.error : null,
    retry: () => (rows.length ? fetchNextPage() : feed.refetch()),
    first: view.data?.first || from,
    countsOn: () => counts.data || {},
    open: async id => (await rpc('activity_roll', { p_id: id })).map(r => fromServer(r, { tz, me, scope, wallOf })),
    undo: async id => {
      const r = await teamApi(supabase).athena.undo(id)
      if (r?.ok === false) throw new Error(r.say || 'That can’t be undone any more.')
      await qc.invalidateQueries({ queryKey: ['p1231'] })
    },
  }
}
