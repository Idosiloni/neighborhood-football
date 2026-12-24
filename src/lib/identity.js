// Who is using this phone: one personal code per group he is in, and which group is open now.
// Every request carries the open group's code, and the database shows only that group.
const KEY = 'my-player-code' // the open group's code (same key as before groups existed)
const GROUPS = 'my-groups' // [{ code, id, name }]

const read = (key) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // private mode: works for this visit only
  }
}

export function getMyCode() {
  return read(KEY)
}

export function myGroups() {
  try {
    return JSON.parse(read(GROUPS)) ?? []
  } catch {
    return []
  }
}

// The open group, as far as this phone knows ({ code, id, name } or null).
export function currentGroup() {
  const code = getMyCode()
  return myGroups().find((g) => g.code === code) ?? null
}

// Opens the group of this code. With group ({ id, name }) it is remembered in the list too;
// an older code for the same group is replaced.
export function setMyCode(code, group) {
  const c = code?.trim().toLowerCase() || null
  write(KEY, c)
  if (c && group?.id) {
    const rest = myGroups().filter((g) => g.code !== c && g.id !== group.id)
    write(GROUPS, JSON.stringify([...rest, { code: c, id: group.id, name: group.name }]))
  }
}

// This phone leaves a group (the player stays in it). Opens another group if there is one.
export function forgetMyCode(code) {
  const rest = myGroups().filter((g) => g.code !== code)
  write(GROUPS, JSON.stringify(rest))
  if (getMyCode() === code) write(KEY, rest.at(-1)?.code ?? null)
}

// Switching groups: every screen reloads with the other group's data.
export function openGroup(code) {
  write(KEY, code)
  window.location.hash = '#/'
  window.location.reload()
}

// A notification opens /?g=<group id>#/screen: that group, if this phone is in it, then a clean address.
export function followGroupLink() {
  let id = null
  try {
    id = new URLSearchParams(window.location.search).get('g')
  } catch {
    return
  }
  if (!id) return
  const group = myGroups().find((g) => g.id === id)
  if (group) write(KEY, group.code)
  window.history.replaceState(null, '', window.location.pathname + window.location.hash)
}

// Phones that opened the live app before Dec 2026 were left with the demo's made-up group and code.
// Takes them out once, and nothing else.
export function forgetDemo() {
  const DEMO = 'football-demo-v3'
  const saved = read(DEMO)
  if (!saved) return
  try {
    for (const code of Object.values(JSON.parse(saved).codes ?? {})) {
      if (code === getMyCode() || myGroups().some((g) => g.code === code)) forgetMyCode(code)
    }
  } catch {
    // unreadable: only remove it
  }
  write(DEMO, null)
}
