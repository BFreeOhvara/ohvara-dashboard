// P1172 — one Dialer per account. When another device starts it, the session this device ran ends 'taken_over'. This
// device then shows it stopped (with why) and hides the other device's session until it starts the Dialer again.
// Pure (the end-reason lookup is passed in) so node --test runs it; used by hooks/dialerReal.js.
export function makeTaken() {
  let taken = false
  const startedHere = new Set()
  return {
    // data: my_dialer's answer; prev: the session id this device had. Returns the data to show and the id to act on.
    async view(data, prev, endReason) {
      const cur = data?.session?.id || null
      if (!taken && prev && prev !== cur && (await endReason(prev)) === 'taken_over') taken = true
      if (!taken) return { data, id: cur }
      const theirs = !!data?.session && !startedHere.has(data.session.id)
      return { data: { ...data, ...(theirs ? { session: null, call: null } : null), taken_over: true }, id: theirs ? null : cur }
    },
    started(id) { if (id) { startedHere.add(id); taken = false } },
  }
}
