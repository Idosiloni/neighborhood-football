import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canPlayThree, hasThirdTeam, minForThree, nextThree, orderThree, splitThree, syncPresent, threeByDefault, threeSizes } from '../src/lib/threeTeams.js'
import { splitTeams } from '../src/lib/teams.js'

function seeded(seed) {
  return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296)
}
const mk = (n, keepers = []) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, night_id: 'n', position: keepers.includes(i) ? 'gk' : 'any', arrived_at: `2026-12-26T09:${String(i).padStart(2, '0')}:00Z` }))
const ids = (list) => list.map((p) => p.id)
const byId = (list) => Object.fromEntries(list.map((p) => [p.id, p]))
// make_teams as the app sees it: splits everyone here who isn't on the bench.
const maker = (players, ratingOf, random) => async (bench) => splitTeams(players.filter((p) => !bench.includes(p.id)), ratingOf, { random, samples: 400 })
const averages = (teams, ratingOf) => teams.map((t) => t.reduce((s, id) => s + ratingOf(id), 0) / t.length)

test('three teams: offered from 13 players at 6 a side, first choice from 17, sizes at most one apart', () => {
  assert.equal(minForThree(6), 12)
  assert.deepEqual([12, 13, 16, 17, 18, 20].map((n) => canPlayThree(n, 6)), [false, true, true, true, true, true])
  assert.deepEqual([13, 16, 17, 18].map((n) => threeByDefault(n, 6)), [false, false, true, true])
  assert.equal(canPlayThree(23, 11), false) // 11 a side: make_teams needs 18 for any two teams
  assert.equal(canPlayThree(27, 11), true)
  assert.deepEqual([15, 16, 17, 18, 19].map(threeSizes), [[5, 5, 5], [6, 5, 5], [6, 6, 5], [6, 6, 6], [7, 6, 6]])
})

test('split into three: everyone once, right sizes, one goalkeeper each, balanced', async () => {
  for (let n = 13; n <= 21; n++) {
    for (let s = 1; s <= 6; s++) {
      const random = seeded(n * 100 + s)
      const players = mk(n, [0, 4, 9])
      const r = Object.fromEntries(ids(players).map((id) => [id, random() * 100]))
      const teams = await splitThree(players, maker(players, (id) => r[id], random), { random })
      assert.deepEqual(teams.flat().sort(), ids(players).sort())
      assert.deepEqual(teams.map((t) => t.length).sort().reverse(), threeSizes(n))
      for (const t of teams) assert.equal(t.filter((id) => ['p0', 'p4', 'p9'].includes(id)).length, 1)
      const avg = averages(teams, (id) => r[id])
      assert.ok(Math.max(...avg) - Math.min(...avg) < 6, `${n} players, seed ${s}: ${avg}`)
    }
  }
})

test('who waits first: the odd team out, then the last to arrive; not those who already sat', () => {
  const p17 = mk(17)
  const t17 = [ids(p17).slice(0, 5), ids(p17).slice(5, 11), ids(p17).slice(11)]
  assert.deepEqual(orderThree(t17, p17, []).bench, t17[0]) // 6 v 6 on the pitch, the five wait
  const p16 = mk(16)
  const t16 = [ids(p16).slice(0, 5), ids(p16).slice(5, 11), ids(p16).slice(11)]
  assert.deepEqual(orderThree(t16, p16, []).bench, t16[1]) // 5 v 5, the six wait
  const p18 = mk(18)
  const t18 = [ids(p18).slice(0, 6), ids(p18).slice(6, 12), ids(p18).slice(12)]
  assert.deepEqual(orderThree(t18, p18, []).bench, t18[2])
  assert.notDeepEqual(orderThree(t18, p18, [{ night_id: 'n', num: 1, team_a: t18[0], team_b: t18[1], bench: t18[2] }]).bench, t18[2])
})

const T = { A: ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'], B: ['p6', 'p7', 'p8', 'p9', 'p10', 'p11'], C: ['p12', 'p13', 'p14', 'p15', 'p16', 'p17'] }
const first = (extra = {}) => ({ num: 1, night_id: 'n', team_a: T.A, team_b: T.B, bench: T.C, winner: 'a', ...extra })
const next = (match, present, { players = mk(20), matches = [match], stays, seed = 1 } = {}) =>
  nextThree({ match, presentIds: present, playersById: byId(players), tonightMatches: matches, stays, random: seeded(seed) })

test('18 players: the winner stays on its side, the waiting team comes in whole, the loser waits whole', () => {
  const all = ids(mk(18))
  const x = next(first(), all)
  assert.deepEqual([x.team_a, x.team_b, x.bench, x.stays], [T.A, T.C, T.B, 'a'])
  assert.deepEqual([x.entering, x.leaving, x.moved, x.joined], [T.C, T.B, [], []])
  const y = next(first({ winner: 'b' }), all)
  assert.deepEqual([y.team_a, y.team_b, y.bench], [T.C, T.B, T.A])
})

test('a goalkeeper-only player goes off with his team', () => {
  const x = next(first(), ids(mk(18)), { players: mk(18, [6]) })
  assert.ok(x.bench.includes('p6'))
})

test('a draw: the team on longer goes off; or picked by hand', () => {
  const all = ids(mk(18))
  const m1 = first()
  const m2 = { ...first({ winner: 'draw' }), num: 2, team_a: T.A, team_b: T.C, bench: T.B }
  assert.deepEqual(next(m2, all, { matches: [m1, m2] }).bench, T.A)
  assert.deepEqual(next(m2, all, { matches: [m1, m2], stays: 'a' }).bench, T.C)
})

test('17 players: always 6 v 6, one of the losers fills in, and goes back to his team when it comes in', () => {
  const all = ids(mk(17))
  const C5 = T.C.slice(0, 5)
  const m1 = first({ bench: C5 })
  const x = next(m1, all)
  assert.deepEqual([x.team_a.length, x.team_b.length, x.bench.length], [6, 6, 5])
  assert.equal(x.moved.length, 1)
  const filler = x.moved[0].id
  assert.ok(T.B.includes(filler) && x.team_b.includes(filler) && x.moved[0].to === 'b')
  // C (with the filler) loses to A: B comes back in whole again, the filler with it.
  const m2 = { num: 2, night_id: 'n', team_a: x.team_a, team_b: x.team_b, bench: x.bench, winner: 'a' }
  const y = next(m2, all, { matches: [m1, m2] })
  assert.deepEqual([...y.team_b].sort(), [...T.B].sort())
  assert.deepEqual([...y.bench].sort(), [...C5].sort())
})

test('late arrivals join the smallest team, a keeper joins a team without one, nobody is lost', () => {
  const m = first({ bench: T.C.slice(0, 5) })
  const x = next(m, [...ids(mk(17)), 'late'], { players: [...mk(17), { id: 'late', position: 'any' }] })
  assert.ok(x.team_b.includes('late'))
  assert.deepEqual([x.team_a.length, x.team_b.length, x.bench.length, x.moved.length], [6, 6, 6, 0])
  const y = next(first(), [...ids(mk(18)), 'gk'], { players: [...mk(18, [0, 12]), { id: 'gk', position: 'gk' }] })
  assert.ok(y.bench.includes('gk')) // A and C have a keeper, B (going off) has none
})

test('people go home: teams stay at most one apart, only as many move as needed', () => {
  // Two of the waiting team left: 6, 6 and 4 → 6 v 6 would empty the third, so 6-5-5.
  const present = ids(mk(18)).filter((id) => !['p12', 'p13'].includes(id))
  const x = next(first(), present)
  assert.equal(x.moved.length, 1)
  assert.deepEqual([x.team_a.length, x.team_b.length, x.bench.length], [6, 5, 5])
  assert.deepEqual(x.team_a, T.A)
})

test('is it a three-team day? by the size of the waiting group', () => {
  const g = (a, b, c) => ({ team_a: T.A.slice(0, a), team_b: T.B.slice(0, b), bench: T.C.slice(0, c) })
  assert.ok(hasThirdTeam(g(6, 6, 6)) && hasThirdTeam(g(6, 6, 5)) && hasThirdTeam(g(5, 5, 6)) && hasThirdTeam(g(6, 5, 4)))
  assert.ok(!hasThirdTeam(g(6, 6, 4)) && !hasThirdTeam(g(6, 6, 2)) && !hasThirdTeam(g(6, 6, 0)) && !hasThirdTeam({ team_a: T.A, team_b: T.B }))
})

test('marked in or out while the teams are on screen', () => {
  const g = { a: T.A, b: T.B, bench: T.C.slice(0, 5) }
  const all = [...T.A, ...T.B, ...T.C.slice(0, 5)]
  assert.equal(syncPresent(g, all, { three: true }), g)
  assert.deepEqual(syncPresent(g, [...all, 'new'], { three: true }).bench, [...T.C.slice(0, 5), 'new'])
  const less = syncPresent(g, all.filter((id) => id !== 'p6').concat('new'), { size: 6 })
  assert.deepEqual(less.b, [...T.B.slice(1), 'new'])
  assert.deepEqual(syncPresent({ a: T.A, b: T.B, bench: [] }, [...T.A, ...T.B, 'new'], { size: 6 }).bench, ['new'])
})

test('whole evenings, 13 to 21 players, people coming and going, draws: always three fair teams', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const random = seeded(seed)
    let n = 13 + Math.floor(random() * 9)
    const pool = mk(26, random() < 0.5 ? [2, 8] : [1])
    let present = ids(pool).slice(0, n)
    const sizes = threeSizes(n)
    let at = 0
    const teams = sizes.map((s) => present.slice(at, (at += s)))
    let m = { num: 1, night_id: 'n', ...(({ a, b, bench }) => ({ team_a: a, team_b: b, bench }))(orderThree(teams, pool.slice(0, n), [], random)) }
    const matches = []
    for (let g = 1; g <= 14; g++) {
      m.winner = random() < 0.15 ? 'draw' : random() < 0.5 ? 'a' : 'b'
      matches.push(m)
      if (random() < 0.2) present = present.filter((_, i) => i !== 3)
      if (random() < 0.2 && n < 26) present = [...present, `p${n++}`]
      if (present.length < 13) break
      const x = nextThree({ match: m, presentIds: present, playersById: byId(pool), tonightMatches: matches, random })
      const got = [x.team_a, x.team_b, x.bench]
      assert.deepEqual(got.flat().sort(), [...present].sort(), `seed ${seed} game ${g}`)
      const len = got.map((t) => t.length)
      assert.ok(Math.max(...len) - Math.min(...len) <= 1, `seed ${seed} game ${g}: ${len}`)
      if (present.length % 3 === 2) assert.equal(x.team_a.length, x.team_b.length, `seed ${seed} game ${g}: ${len}`)
      // Whoever waited plays now (nobody sits twice in a row).
      const playing = new Set([...x.team_a, ...x.team_b])
      for (const id of m.bench) if (present.includes(id)) assert.ok(playing.has(id), `seed ${seed} game ${g}: ${id} waits again`)
      m = { num: g + 1, night_id: 'n', team_a: x.team_a, team_b: x.team_b, bench: x.bench }
      assert.ok(hasThirdTeam(m))
    }
  }
})
