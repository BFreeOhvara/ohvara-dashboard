// P1279 — Admin › Tests that need you: the words, as plain logic (no React, runs under node --test).
// The server decides how a test went (migration 398, owner_test_settle); this only says it. Page: adminshell/Tests1279.jsx.
// The next test that needs a phone or an inbox adds its entry here. How: the vault's "Robot Tester P1248".
export const TESTS = {
  real_call: {
    title: 'A real call with the Call button',
    about: cell => `Your phone ending in ${cell} rings. Pick up, press 1, and Ohvara calls a robot that talks by itself. Listen a few seconds, then hang up.`,
    limit: 'Ends by itself after 5 minutes. Costs a few cents.',
    steps: {
      calling_agent: ['Calling your phone', 'Pick up, then press 1.'],
      agent_on: ['Press 1 on your phone', 'Then Ohvara calls the robot.'],
      calling_client: ['Calling the robot', 'Stay on your phone.'],
      live: ['You’re connected', 'Listen a few seconds, then hang up.'],
      ended: ['Checking how it went', 'This takes a second.'],
    },
    checks: [
      ['rang', 'Your phone rang'],
      ['pressed', 'You pressed 1'],
      ['connected', 'The robot picked up and you were connected'],
      ['saved', 'The call was saved'],
      ['result', 'The call’s result was saved'],
    ],
    ask: 'Could you hear the robot?',
  },
}

const NOT_DONE = {
  no_press: 'You picked up, but 1 wasn’t pressed.',
  agent_cancelled: 'You picked up, but pressed something other than 1.',
  agent_no_answer: 'Your phone rang and nobody picked up.',
  agent_busy: 'Your phone was busy.',
  agent_hung_up: 'You hung up before the robot picked up.',
}
const BROKE = {
  ring_failed: 'Your phone couldn’t be rung.',
  agent_failed: 'Your phone couldn’t be reached.',
  client_dial_failed: 'You pressed 1, but the robot couldn’t be called.',
  client_no_answer: 'You pressed 1, but the robot never picked up.',
  client_busy: 'You pressed 1, but the robot’s line was busy.',
  client_failed: 'You pressed 1, but the robot’s line couldn’t be reached.',
  not_saved: 'The call went through, but Ohvara didn’t save it.',
  result_not_saved: 'The call went through, but its result didn’t save.',
  gone: 'The call’s record is missing.',
}
export function whyWords(result, why) {
  const w = String(why || '')
  if (result === 'not_done') return NOT_DONE[w] || 'The call ended before it reached the robot.'
  if (w.startsWith('predial')) return 'Ohvara’s own calling rules stopped the call.'
  if (w.startsWith('no_word')) return 'The phone company never told Ohvara how the call went.'
  return BROKE[w] || 'The call ended in a way Ohvara doesn’t know.'
}

export const secsWords = s => (Number(s) >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.max(0, Math.round(Number(s) || 0))} second${Math.round(Number(s)) === 1 ? '' : 's'}`)

// What the card says. test: one of owner_tests().tests. Gives { state, head, line, checks, ask } where state is
// idle | going | works | broke | not_done, and checks are [words, true | false | null (never got that far)].
export function cardOf(test) {
  const t = TESTS[test?.key], r = test?.run
  if (!t) return null
  if (!r) return { state: 'idle', head: null, line: null, checks: [], ask: null }
  if (r.open) { const [head, line] = t.steps[r.step] || t.steps.calling_agent; return { state: 'going', head, line, checks: [], ask: null } }
  let stopped = false
  const checks = t.checks.map(([k, words]) => {
    if (stopped) return [words, null]
    const ok = r.checks?.[k] === true
    if (!ok && k !== 'saved') stopped = true
    return [k === 'saved' && ok && r.checks.secs != null ? `${words}: ${secsWords(r.checks.secs)}` : words, ok]
  })
  if (r.result === 'works') {
    if (r.heard === false) return { state: 'broke', head: 'Something broke', line: 'The call connected, but you couldn’t hear the robot. It’s written down for Raven.', checks, ask: null }
    return { state: 'works', head: 'It works', line: r.heard ? 'And you heard the robot. This one is done.' : 'One thing only you know:', checks, ask: r.heard == null ? t.ask : null }
  }
  if (r.result === 'not_done') return { state: 'not_done', head: 'Not finished', line: `${whyWords('not_done', r.why)} Nothing is broken. Tap I’m ready to go again.`, checks: [], ask: null }
  return { state: 'broke', head: 'Something broke', line: `${whyWords('broke', r.why)} It’s written down for Raven.`, checks, ask: null }
}

// The sample portal: the same steps by themselves, nothing rings.
export const SAMPLE_TESTS = [{ key: 'real_call', cell: '0100', run: null }]
export const SAMPLE_STEPS = ['calling_agent', 'agent_on', 'calling_client', 'live']
export const SAMPLE_DONE = { open: false, result: 'works', heard: null, checks: { rang: true, pressed: true, connected: true, saved: true, result: true, secs: 12 } }
