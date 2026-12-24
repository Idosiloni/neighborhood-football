// Three teams for the whole day: the winner stays on, the waiting team comes in, the loser waits.
// Nothing new is stored: a match already keeps team_a, team_b and bench, and the bench is the third team.
// Ratings never reach the phone. The balanced split asks the same make_teams the two-team day uses.
import { minPlayers, playStreak, stayingSide, suggestBench, TEAM_SIZE } from './teams.js'

const isKeeper = (p) => p?.position === 'gk'

// Fewest players for three teams: any two of them must be enough for make_teams (12 for 6 a side).
export const minForThree = (teamSize = TEAM_SIZE) => 3 * Math.ceil(minPlayers(teamSize) / 2)

// Three teams are offered when two full teams leave someone waiting.
export const canPlayThree = (count, teamSize = TEAM_SIZE) => count > 2 * teamSize && count >= minForThree(teamSize)

// Nearly three full teams (17 for 6 a side): the first choice when the teams are made.
export const threeByDefault = (count, teamSize = TEAM_SIZE) => canPlayThree(count, teamSize) && count >= 3 * teamSize - 1

// 17 → [6, 6, 5]
export const threeSizes = (count) => [0, 1, 2].map((i) => Math.floor((count + 2 - i) / 3))

// Does this match look like one of a three-team day? The waiting group is about a whole team.
// Phones that didn't start the match can only go by this; the one that did remembers (teamStyle.js).
export const hasThirdTeam = (match) => {
  const bench = match.bench?.length ?? 0
  return bench >= 3 && bench >= Math.min(match.team_a.length, match.team_b.length) - 1
}

function shuffle(list, random) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Three balanced teams out of splits into two: a random deal, then each pair in turn is split again
// evenly (makeTeams(bench) splits everyone here who isn't on the bench). Every round brings the three
// closer, so after ROUNDS they are as close as a usual two-team split.
const ROUNDS = 6
export async function splitThree(players, makeTeams, { random = Math.random, rounds = ROUNDS } = {}) {
  const teams = [[], [], []]
  // Goalkeepers-only one per team first, then everyone else to whoever is shortest.
  const order = [...shuffle(players.filter(isKeeper), random), ...shuffle(players.filter((p) => !isKeeper(p)), random)]
  for (const p of order) teams.reduce((s, x) => (x.length < s.length ? x : s)).push(p.id)
  for (let i = 0; i < rounds; i++) {
    const rest = i % 3
    const [x, y] = [0, 1, 2].filter((k) => k !== rest)
    const { a, b } = await makeTeams(teams[rest])
    teams[x] = a
    teams[y] = b
  }
  return teams
}

// Which of the three waits first: even sides on the pitch come first (with 17 the five wait),
// then the team with the most players whose turn it is to sit (suggestBench: sat least, came last).
export function orderThree(teams, present, matches, random = Math.random) {
  const turn = new Set(suggestBench(present, matches, Math.round(present.length / 3), random))
  const rank = (i) => {
    const [x, y] = teams.filter((_, k) => k !== i)
    return Math.abs(x.length - y.length) * 100 - teams[i].filter((id) => turn.has(id)).length
  }
  const wait = [0, 1, 2].reduce((best, i) => (rank(i) < rank(best) ? i : best))
  const [a, b] = teams.filter((_, k) => k !== wait)
  return { a, b, bench: teams[wait] }
}

// How many of tonight's matches (waiting together counts too) he spent on the same team as these players.
function togetherness(id, ids, matches) {
  const mates = new Set(ids)
  let n = 0
  for (const m of matches) {
    const mine = [m.team_a, m.team_b, m.bench ?? []].find((g) => g.includes(id))
    if (mine) n += mine.filter((x) => mates.has(x)).length
  }
  return n
}

// The next match of a three-team day. Teams stay as they are, except what the pitch forces:
// - whoever went home is dropped, whoever arrived joins the smallest team;
// - teams two or more apart get evened out;
// - when the side on the pitch is one short and the team going off isn't, one of its players fills in
//   (first someone who belongs with that side: he filled in for the others last time).
// stays: 'a' | 'b' to decide by hand (after a draw); otherwise the winner, or stayingSide's draw rule.
export function nextThree({ match, presentIds, playersById, tonightMatches, stays, random = Math.random }) {
  const present = new Set(presentIds)
  const upTo = tonightMatches.filter((m) => m.num <= match.num)
  const stay = stays ?? stayingSide(match, presentIds, upTo)
  const off = stay === 'a' ? 'b' : 'a'
  const here = (ids) => (ids ?? []).filter((id) => present.has(id))
  const teams = { stay: here(match[`team_${stay}`]), next: here(match.bench), off: here(match[`team_${off}`]) }
  const keeper = (id) => isKeeper(playersById[id])

  const placed = new Set([...teams.stay, ...teams.next, ...teams.off])
  const joined = presentIds.filter((id) => !placed.has(id))
  const smallest = (order, size = (t) => teams[t].length) => order.reduce((s, t) => (size(t) < size(s) ? t : s))
  const byNeed = ['next', 'stay', 'off']
  for (const id of joined) {
    // A goalkeeper-only player goes where there is no keeper yet.
    const size = keeper(id) ? (t) => teams[t].filter(keeper).length * 100 + teams[t].length : undefined
    teams[smallest(byNeed, size)].push(id)
  }

  const moved = []
  const jitter = new Map(presentIds.map((id) => [id, random()]))
  const tired = (id) => upTo.filter((m) => m.team_a.includes(id) || m.team_b.includes(id)).length + playStreak(id, upTo) * 10
  const waited = new Set(match.bench ?? [])
  const move = (from, to) => {
    // Joining those who wait now: whoever played most, never someone who has just waited.
    const rest = to === 'off' ? -1 : 1
    const free = rest < 0 ? teams[from].filter((id) => !waited.has(id)) : teams[from]
    const field = free.filter((id) => !keeper(id))
    const pick = [...(field.length ? field : free.length ? free : teams[from])].sort(
      (x, y) =>
        togetherness(y, teams[to], upTo) - togetherness(x, teams[to], upTo) ||
        (tired(x) - tired(y)) * rest ||
        jitter.get(x) - jitter.get(y),
    )[0]
    teams[from] = teams[from].filter((id) => id !== pick)
    teams[to].push(pick)
    if (!joined.includes(pick)) moved.push({ id: pick, to })
  }
  for (;;) {
    const to = smallest(byNeed)
    const from = ['off', 'next', 'stay'].reduce((l, t) => (teams[t].length > teams[l].length ? t : l))
    if (teams[from].length - teams[to].length < 2) break
    if (from === 'next' && to === 'off') {
      move('next', 'stay')
      move('stay', 'off')
    } else move(from, to)
  }
  if (teams.stay.length !== teams.next.length) {
    const short = teams.stay.length < teams.next.length ? 'stay' : 'next'
    if (teams.off.length > teams[short].length) move('off', short)
  }

  const played = new Set([...match.team_a, ...match.team_b])
  const pitch = [...teams.stay, ...teams.next]
  return {
    team_a: stay === 'a' ? teams.stay : teams.next,
    team_b: stay === 'b' ? teams.stay : teams.next,
    bench: teams.off,
    stays: stay,
    entering: pitch.filter((id) => !played.has(id)),
    leaving: teams.off.filter((id) => played.has(id)),
    joined,
    // Who changed teams, and which side of the pitch (or the waiting team) he is with now.
    moved: moved.map(({ id, to }) => ({ id, to: to === 'off' ? 'bench' : to === 'stay' ? stay : off })),
  }
}

// Someone was marked in or out while the teams were on screen, before the match started.
// groups: { a, b, bench }. three: the bench is a team, and newcomers join the smallest of the three.
// Otherwise they join the shorter side while it has fewer than size players, then wait.
export function syncPresent(groups, presentIds, { three = false, size = TEAM_SIZE } = {}) {
  const present = new Set(presentIds)
  const next = Object.fromEntries(['a', 'b', 'bench'].map((k) => [k, groups[k].filter((id) => present.has(id))]))
  const known = new Set([...groups.a, ...groups.b, ...groups.bench])
  for (const id of presentIds) {
    if (known.has(id)) continue
    const shortest = (keys) => keys.reduce((s, k) => (next[k].length < next[s].length ? k : s))
    const side = shortest(['a', 'b'])
    const to = three ? shortest(['bench', 'a', 'b']) : next[side].length < size ? side : 'bench'
    next[to].push(id)
  }
  const same = ['a', 'b', 'bench'].every((k) => next[k].length === groups[k].length && next[k].every((id, i) => id === groups[k][i]))
  return same ? groups : next
}
