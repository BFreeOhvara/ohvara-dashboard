import { useTeamTab } from '../useTeamPage'
import { useInAgency } from './useAgency'

// P1298 — somebody on our team who hasn't sold yet sees their way to the first sale on Overview (FirstSale.jsx) until they do.
export const useStarting = book => { const team = useTeamTab(), inside = useInAgency(); return inside && team.visible && !team.show && !book.rows.some(r => !r.mine) }
