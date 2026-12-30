// P1229 — wakes Eterna Watcher through its Grok routine. The address and the key come from the database and go nowhere else: never into a
// log, an answer or anything an AI reads. It only says why it's awake; the bot asks the door for the questions itself.
export async function wake(url: string, key: string, what: 'refresh' | 'questions'): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'Ohvara', do: what }) })
    return r.status === 200
  } catch { return false }
}
