// The one outbox of this phone (see outbox.js), wired to the API.
import { useSyncExternalStore } from 'react'
import { api } from '../data'
import { createOutbox } from './outbox.js'
import { getMyCode } from './identity'

const store = (() => {
  try {
    return window.localStorage
  } catch {
    return null
  }
})()

// A request that hangs on a weak signal is given up after a while, and tried again.
const GIVE_UP_MS = 12_000

async function send(op) {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), GIVE_UP_MS)
  const opts = { signal: stop.signal }
  try {
    if (op.type === 'goal') await api.addGoal(op.goal, opts)
    else if (op.type === 'undo') await api.deleteGoal(op.goalId, opts)
    else await api.updateMatch(op.match, op.fields, { ...opts, onlyLive: op.onlyLive })
  } finally {
    clearTimeout(timer)
  }
}

export const pitch = createOutbox({ send, code: getMyCode, storage: store })

window.addEventListener('online', () => pitch.flush())
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pitch.flush())
pitch.flush() // whatever waited when the app was last closed

export function usePitch() {
  useSyncExternalStore(pitch.subscribe, pitch.version)
  return pitch
}

// The match this phone runs, as last loaded: opening the app with no signal still shows it.
const LAST = 'pitch-last-match'
export function keepMatch(data) {
  try {
    store?.setItem(LAST, JSON.stringify({ code: getMyCode(), data }))
  } catch {
    // no room: only means it can't be opened without signal
  }
}
export function keptMatch(id) {
  try {
    const kept = JSON.parse(store?.getItem(LAST))
    return kept?.code === getMyCode() && kept.data?.match?.id === id ? kept.data : null
  } catch {
    return null
  }
}
