// P1293 — the one switch for Servicing. Until there are VAs, nothing our VAs would do is on a page: hand-off and packet check calls, "our
// team", the 5 stages, asking for a service, the Servicing plan. Nothing is deleted. Turn this on and it all comes back
// (?servicing=on shows it on the sample).
export const SERVICING = new URLSearchParams(globalThis.window?.location?.search || '').get('servicing') === 'on'
