import PayPage from '../template/Pay1243'
import { SubPage } from '../template/m/AppKit'
import { useAdmSource } from './data'

// P1284 — the owner sells too: the same Pay page every agent has, opened from his name menu. Desktop page and phone screen.
export function MyPayPage() { return <PayPage src={useAdmSource()} /> }
export function AMyPay() { return <SubPage big title="Pay" line="What your deals should pay, and when"><PayPage phone src={useAdmSource()} /></SubPage> }
