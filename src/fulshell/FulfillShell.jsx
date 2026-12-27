import { useMemo } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import '../template/template.css'
import { NoteProvider, AccountProvider } from '../template/kit'
import { ErrorBoundary } from '../components/shared/ErrorBoundary'
import { ConfirmEmailBanner } from '../components/layout/ConfirmEmailBanner'
import { VaShellFrame } from '../template/m/va/VaFrame'
import { fulRoutes } from '../template/ful/routes'
import { FulDataProvider } from '../template/ful/data'
import { REAL } from '../hooks/fulRealData'
import { useDataMode } from '../hooks/useDataMode'
import { FUL } from './paths'
import { useAccountTraining } from './training/account'
import { ArrivalGetApp } from '../components/shared/ArrivalGetApp'

// P845 — the Fulfillment (VA) portal: the rebuilt VA pages (src/template/ful) at the real Fulfillment URLs. ShellSwap
// decides who gets here and passes the real name, the real sign-out and the delete-account dialog.
// P1017 — a real VA sees only real data from the first second; only test accounts (is_test) see the sample pages.
// Admins (and the test VA) can preview real data for themselves with View: Sample / Real in the avatar menu. In real
// mode FulDataProvider hands the pages the real hooks (hooks/fulRealData.js). The tree is keyed on the mode, so a switch
// remounts it and no page swaps hooks mid-mount.
function Page({ children }) {
  const { pathname } = useLocation()
  return (
    <ErrorBoundary resetKey={pathname}>
      <ConfirmEmailBanner />
      {children}
    </ErrorBoundary>
  )
}

export default function FulfillShell({ account }) {
  const { mode, canPreview, setView } = useDataMode()
  const real = mode === 'real'
  useAccountTraining(account) // P1275: training is kept with the account, so the phone knows what was done on a computer
  const live = useMemo(() => ({ ...account, view: { mode, canPreview, setView } }), [account, mode, canPreview, setView])
  return (
    <AccountProvider value={live}>
      <FulDataProvider key={mode} impl={real ? REAL : null}>
        <NoteProvider>
          <Routes>
            <Route element={<VaShellFrame />}>{fulRoutes({ preview: false, wrap: el => <Page>{el}</Page> })}</Route>
            <Route path="*" element={<Navigate to={FUL.today} replace />} />
          </Routes>
          {/* P1140: Get the phone app opens by itself once, right after a new account lands on a phone's web browser */}
          <ArrivalGetApp account={account} />
        </NoteProvider>
      </FulDataProvider>
    </AccountProvider>
  )
}
