import { useEffect, useState } from 'react'
import { api } from '../data'
import { getMyCode } from './identity'
import { untilAnswered } from './retry.js'

// True when this phone may change things (it has an active player's code). With no signal, a phone
// that has a code counts as one until the server says otherwise.
export function useMember() {
  const [member, setMember] = useState(undefined)
  useEffect(() => untilAnswered(() => api.isMember(), setMember, () => setMember(Boolean(getMyCode()))), [])
  return member
}
