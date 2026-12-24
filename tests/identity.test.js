import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const store = new Map()
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }
const { forgetDemo, getMyCode, myGroups, setMyCode } = await import('../src/lib/identity.js')

beforeEach(() => store.clear())
const demo = () => store.set('football-demo-v3', JSON.stringify({ codes: { p1: 'demo1', p2: 'demo2' } }))

test('a newcomer left with the demo code gets a clean phone', () => {
  demo()
  setMyCode('demo1', { id: 'gd', name: 'Demo' })
  forgetDemo()
  assert.equal(getMyCode(), null)
  assert.deepEqual(myGroups(), [])
  assert.equal(store.has('football-demo-v3'), false)
})

test('a player who joined since keeps the real group open, without the demo one', () => {
  demo()
  setMyCode('demo1', { id: 'gd', name: 'Demo' })
  setMyCode('real1', { id: 'g1', name: 'Sportek' })
  forgetDemo()
  assert.equal(getMyCode(), 'real1')
  assert.deepEqual(myGroups().map((g) => g.id), ['g1'])
})

test('nothing from the demo: nothing changes', () => {
  setMyCode('real1', { id: 'g1', name: 'Sportek' })
  forgetDemo()
  assert.equal(getMyCode(), 'real1')
  assert.equal(myGroups().length, 1)
})
