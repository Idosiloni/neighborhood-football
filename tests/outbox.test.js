import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createOutbox, isFinal, overlay } from '../src/lib/outbox.js'

const tick = () => new Promise((r) => setTimeout(r, 0))
const offline = () => Object.assign(new Error('TypeError: Failed to fetch'), { code: '' })
const goal = (id, team = 'a', at = '2026-12-26T08:00:00.000Z') => ({ type: 'goal', match: 'm1', goal: { id, match_id: 'm1', team, created_at: at } })

// A phone: its storage, a network that can be off, and a server that remembers what it got.
function phone({ storage = new Map(), code = 'me' } = {}) {
  const p = { down: false, error: null, got: [], waits: [], code }
  p.storage = { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k), map: storage }
  p.box = createOutbox({
    send: async (op) => {
      if (p.down) throw offline()
      if (p.error) throw p.error
      p.got.push(op.goal?.id ?? op.goalId ?? op.fields)
    },
    code: () => p.code,
    storage: p.storage,
    wait: (fn, ms) => { p.waits.push(ms); p.retry = fn; return 1 },
    cancel: () => {},
  })
  return p
}

test('with signal: sent right away, in order, nothing left on the phone', async () => {
  const p = phone()
  p.box.add(goal('g1'))
  p.box.add({ type: 'match', match: 'm1', fields: { status: 'finished' }, onlyLive: true })
  await tick()
  assert.deepEqual(p.got, ['g1', { status: 'finished' }])
  assert.equal(p.box.waiting('m1'), 0)
  assert.equal(p.storage.map.size, 0)
})

test('no signal: kept, tried again with longer waits, and sent once when it is back', async () => {
  const p = phone()
  p.down = true
  p.box.add(goal('g1'))
  await tick()
  await p.retry()
  await p.retry()
  assert.deepEqual(p.waits, [1000, 2000, 4000])
  assert.equal(p.box.waiting('m1'), 1)
  assert.ok(p.box.stuck())
  p.down = false
  p.box.flush()
  await tick()
  assert.deepEqual(p.got, ['g1'])
  assert.ok(!p.box.stuck())
})

test('the app was closed with no signal: the next opening sends what waited', async () => {
  const p = phone()
  p.down = true
  p.box.add(goal('g1'))
  p.box.add(goal('g2'))
  await tick()
  const again = phone({ storage: p.storage.map })
  assert.equal(again.box.waiting('m1'), 2)
  again.box.flush()
  await tick()
  assert.deepEqual(again.got, ['g1', 'g2'])
})

test('refused by the database: not tried again, and the next ones go on', async () => {
  const p = phone()
  p.error = Object.assign(new Error('no such match'), { code: '23503' })
  p.box.add(goal('g1'))
  await tick()
  assert.equal(p.box.waiting('m1'), 0)
  assert.ok(p.box.refused('m1'))
  p.error = null
  p.box.add(goal('g2'))
  await tick()
  assert.deepEqual(p.got, ['g2'])
  assert.ok(!p.box.refused('m1'))
})

test('another group is open on this phone: its operations wait for their own group', async () => {
  const p = phone()
  p.down = true
  p.box.add(goal('g1'))
  await tick()
  p.down = false
  p.code = 'other'
  p.box.flush()
  await tick()
  assert.deepEqual(p.got, [])
  p.code = 'me'
  p.box.flush()
  await tick()
  assert.deepEqual(p.got, ['g1'])
})

test('since: what a screen loaded before the save still counts for it, and not after', async () => {
  const p = phone()
  const before = p.box.mark()
  p.box.add(goal('g1'))
  await tick()
  assert.equal(p.box.since(before, 'm1').length, 1)
  assert.equal(p.box.since(p.box.mark(), 'm1').length, 0)
  assert.equal(p.box.since(before, 'm2').length, 0)
})

test('which errors are final', () => {
  assert.ok(!isFinal(offline()))
  assert.ok(!isFinal(new Error('aborted')))
  assert.ok(!isFinal({ code: 'ECONNRESET' }))
  assert.ok(!isFinal({ code: 'PGRST001' })) // no connection to the database
  assert.ok(!isFinal({ code: '57014' })) // timed out
  assert.ok(isFinal({ code: '42501' })) // not allowed
  assert.ok(isFinal({ code: '23503' })) // the match is gone
  assert.ok(isFinal({ code: 'P0001' }))
  assert.ok(isFinal({ code: 'PGRST116' }))
})

test('overlay: a goal shows once, in order, also when the server already has it', () => {
  const saved = [{ id: 'g1', team: 'a', created_at: '2026-12-26T08:00:00+00:00' }]
  const x = overlay({ status: 'live' }, saved, [goal('g1'), goal('g0', 'b', '2026-12-26T07:59:00.000Z')])
  assert.deepEqual(x.goals.map((g) => g.id), ['g0', 'g1'])
})

test('overlay: undo, and a finish that only counts while the match is on', () => {
  const finish = { type: 'match', match: 'm1', fields: { status: 'finished', winner: 'a' }, onlyLive: true }
  const reopen = { type: 'match', match: 'm1', fields: { status: 'live', winner: null }, onlyLive: false }
  const ops = [goal('g1'), finish, { type: 'undo', match: 'm1', goalId: 'g1' }, reopen]
  assert.deepEqual(overlay({ status: 'live' }, [], ops.slice(0, 2)), { match: { status: 'finished', winner: 'a' }, goals: [ops[0].goal] })
  assert.deepEqual(overlay({ status: 'live' }, [], ops), { match: { status: 'live', winner: null }, goals: [] })
  assert.equal(overlay({ status: 'finished', winner: 'b' }, [], [finish]).match.winner, 'b') // ended on another phone first
})
