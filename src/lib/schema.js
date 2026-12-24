import { useEffect, useState } from 'react'
import { api } from '../data'
import { untilAnswered } from './retry.js'

let ready
const KEY = 'schema-ok' // this phone has already worked with an up-to-date database
const known = () => {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

// True once the database has groups (schema version 3). With no signal: what this phone saw last
// time, and it keeps asking.
export function useSchemaReady() {
  const [ok, setOk] = useState(ready === undefined ? undefined : ready)
  useEffect(() => {
    if (ready !== undefined) return
    return untilAnswered(() => api.schemaVersion(), (v) => {
      ready = v >= 3
      try {
        if (ready) localStorage.setItem(KEY, '1')
        else localStorage.removeItem(KEY)
      } catch {
        // private mode
      }
      setOk(ready)
    }, () => known() && setOk(true))
  }, [])
  return ok
}
