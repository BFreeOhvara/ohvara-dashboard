import { useEffect } from 'react'
import { Loader, PageWait } from '../components/shared/Loader'
import { isBooted, markBooted } from '../lib/loader'
import { DataError } from './DataState'

// P1026 — the hooks behind DataState's loader (see DataLoading there).
// The portal has opened once its data has been in; every frame reports that here.
export function useBoot(loading) {
  useEffect(() => { if (!loading) markBooted() }, [loading])
}

// The page body of a desktop frame: the page, or its error, or the loader (see DataLoading).
export function useDataBody(status, el) {
  useBoot(status.loading)
  if (status.error) return <DataError onRetry={status.retry} />
  if (!status.loading) return el
  return isBooted() ? <PageWait onRetry={status.retry} /> : <Loader hold />
}

// The phone frames swap the whole page layer for `body` (null = show the page). First load: the full-screen loader.
// A later slow load (P1236): the page's title stays and the mark sits in the middle of the screen; the tab bar stays too.
export function usePhoneBody({ loading, error, retry }, title) {
  useBoot(loading)
  if (error) return { body: <DataError onRetry={retry} /> }
  if (!loading) return { body: null }
  return { body: isBooted() ? <div className="ma-wait">{title && <h1 className="ma-h1">{title}</h1>}<PageWait onRetry={retry} /></div> : <Loader hold /> }
}
