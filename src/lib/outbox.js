// What the phone running a match writes (goals, the clock, the final whistle), kept on the phone
// until the server has it. At the pitch the signal comes and goes: nothing tapped may be lost.
//
// Every write is an operation in one line (first in, first out), saved on the phone as well, so a
// closed app or a refresh doesn't lose it. A write that didn't get through is tried again until it
// does. Each one is safe to send twice (a goal carries its own id), because an answer can get lost
// after the server already saved it.
//
// Operations:
//   { type: 'goal', match, goal }              a goal, with the id it will have in the database
//   { type: 'undo', match, goalId }            that goal didn't happen
//   { type: 'match', match, fields, onlyLive } the clock, the phase, or the result
//
// The screen shows what the server said plus what is still on its way: overlay().

const DAY = 24 * 3600_000
const WAITS = [1000, 2000, 4000, 8000, 15_000]

// An answer from the database itself ("no such match", "not allowed") won't change by asking again.
// Anything else (no signal, a timeout, a server that is restarting) will.
export function isFinal(error) {
  const code = error?.code
  if (typeof code !== 'string' || !/^(PGRST[1-9]|P0|[0-9][0-9A-Z]{4}$)/.test(code)) return false
  return !/^(08|40|53|55|57)/.test(code) // the database is busy or restarting: worth another try
}

// send(op): saves one operation. code(): the personal code of the open group; an operation is only
// ever sent with the code it was made with.
export function createOutbox({ send, code = () => null, storage = null, key = 'pitch-outbox', now = Date.now, wait = (fn, ms) => setTimeout(fn, ms), cancel = (t) => clearTimeout(t) }) {
  let ops = read()
  let done = [] // sent, but maybe not yet in what a screen loaded: { op, at }
  let count = 0 // goes up with every operation that got through
  let sending = false
  let tries = 0
  let timer = null
  let refused = null // the last operation the server said no to
  let version = 0
  const listeners = new Set()

  function read() {
    try {
      const saved = JSON.parse(storage?.getItem(key)) ?? []
      return saved.filter((op) => op?.type && op.match && now() - op.at < DAY)
    } catch {
      return []
    }
  }
  function changed() {
    try {
      if (ops.length) storage?.setItem(key, JSON.stringify(ops))
      else storage?.removeItem(key)
    } catch {
      // no room or private mode: still kept while the app is open
    }
    version++
    listeners.forEach((fn) => fn())
  }

  async function run() {
    if (sending) return
    cancel(timer)
    timer = null
    sending = true
    while (ops.length) {
      const op = ops.find((o) => o.code === code())
      if (!op) break // belongs to another group on this phone: waits until that one is open
      try {
        await send(op)
        done = [...done.slice(-50), { op, at: ++count }]
      } catch (error) {
        if (!isFinal(error)) {
          sending = false
          timer = wait(run, WAITS[Math.min(tries, WAITS.length - 1)])
          tries++
          changed()
          return
        }
        refused = op
      }
      tries = 0
      ops = ops.filter((o) => o !== op)
      changed()
    }
    sending = false
  }

  return {
    add(op) {
      refused = null
      ops = [...ops, { ...op, code: code(), at: now() }]
      changed()
      run()
    },
    // Signal is back, or the phone woke up: don't wait for the next try.
    flush() {
      tries = 0
      if (!sending) run()
    },
    // Forget what waits for a match (it is being cancelled).
    drop(match) {
      ops = ops.filter((o) => o.match !== match)
      changed()
    },
    waiting: (match) => ops.filter((o) => o.match === match).length,
    // The last try didn't get through (so say so on the screen).
    stuck: () => tries > 0 && ops.length > 0,
    refused: (match) => refused?.match === match,
    // Take a mark before loading; since(mark) is everything the loaded data may not have yet.
    mark: () => count,
    since: (mark, match) => [...done.filter((d) => d.at > mark).map((d) => d.op), ...ops].filter((o) => o.match === match),
    version: () => version,
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}

// The match and its goals as they are with these operations done, goals in order.
export function overlay(match, goals, ops) {
  let m = match
  let list = goals
  for (const op of ops) {
    if (op.type === 'goal') {
      if (!list.some((g) => g.id === op.goal.id)) list = [...list, op.goal]
    } else if (op.type === 'undo') {
      list = list.filter((g) => g.id !== op.goalId)
    } else if (op.type === 'match' && m && !(op.onlyLive && m.status !== 'live')) {
      m = { ...m, ...op.fields }
    }
  }
  // Times are compared as times: the database writes them as +00:00, the phone as Z.
  return { match: m, goals: [...list].sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at)) }
}
