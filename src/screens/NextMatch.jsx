import { Fragment, useEffect, useState } from 'react'
import { api } from '../data'
import { useLoad } from '../lib/hooks'
import { useMember } from '../lib/member'
import { useSchemaReady } from '../lib/schema'
import { TEAM } from '../lib/teamsMeta'
import { go } from '../lib/router'
import PageHeader from '../components/PageHeader'
import TeamBoard from '../components/TeamBoard'
import Avatar from '../components/Avatar'
import NeedsUpdate from '../components/NeedsUpdate'
import Icon from '../components/Icon'
import Lineup from '../components/Lineup'
import { writeManaging } from '../lib/managing'
import { GAME } from '../lib/dates'
import { canPlayThree, hasThirdTeam, nextThree, orderThree, splitThree } from '../lib/threeTeams'
import { readStyle, writeStyle } from '../lib/teamStyle'
import { t } from '../i18n'
import Loading from '../components/Loading'

export default function NextMatch({ matchId }) {
  const ready = useSchemaReady()
  return (
    <main className="page">
      <PageHeader title={t('match.nextMatch')} back={`#/match/${matchId}`} />
      {ready === false ? <NeedsUpdate /> : ready ? <Body matchId={matchId} /> : <Loading />}
    </main>
  )
}

// Three teams taking turns: what this phone started, else what the last match's sizes say.
const threeDay = (match) => hasThirdTeam(match) && readStyle(match.id) !== 'rotate'

function Body({ matchId }) {
  const member = useMember()
  const [groups, setGroups] = useState(null)
  const [view, setView] = useState('pitch')
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  // turns = three teams take turns; three = three new teams; rotate | same | shuffle = two teams.
  const [mode, setMode] = useState(null)
  const [stays, setStays] = useState(null) // after a draw: who stays, picked by hand
  const [turn, setTurn] = useState(null) // what nextThree answered
  const [shuffling, setShuffling] = useState(false)

  const { data } = useLoad(async () => {
    const [match, players, suggestion] = await Promise.all([api.getMatch(matchId), api.listPlayers(), api.suggestRotation(matchId)])
    const [matches, attendance, schedule] = await Promise.all([api.listMatches(match.night_id), api.listAttendance(match.night_id), api.getSchedule()])
    const later = matches.find((m) => m.num > match.num)
    return { match, players, suggestion, later, matches, attendance, teamSize: (schedule ?? GAME).team_size }
  }, [matchId])

  // A three-team day: the next team comes in (unless enough went home for two full teams, nobody waiting).
  // Everyone played last time and nobody new is waiting: the same teams again, by default.
  // Otherwise the usual rotation (so late arrivals get in). Either way the others are one tap away.
  useEffect(() => {
    if (!data?.suggestion || mode) return
    const s = data.suggestion
    const played = new Set([...data.match.team_a, ...data.match.team_b])
    const newcomers = [...s.team_a, ...s.team_b, ...s.bench].some((id) => !played.has(id))
    if (threeDay(data.match) && s.team_a.length + s.team_b.length + s.bench.length > 2 * data.teamSize) return pick('turns')
    pick((data.match.bench ?? []).length === 0 && !newcomers ? 'same' : 'rotate')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  if (!data || !groups) return <Loading text={t('match.computing')} />

  const { match, players, suggestion, later, teamSize } = data
  const byId = Object.fromEntries(players.map((p) => [p.id, p]))
  const swap = mode === 'turns' && turn ? turn : suggestion // who goes off and who comes in
  const marks = Object.fromEntries(swap.entering.map((id) => [id, 'in']))
  // The team going off: the loser, or after a draw the one that has been on longer (the rotation decides).
  const loser = (swap.stays ?? match.winner) === 'a' ? 'b' : 'a'
  const three = mode === 'turns' || mode === 'three'
  const presentCount = suggestion.team_a.length + suggestion.team_b.length + suggestion.bench.length
  const modes = threeDay(match)
    ? ['turns', 'same', ...(canPlayThree(presentCount, teamSize) ? ['three'] : ['shuffle']), 'rotate']
    : ['rotate', 'same', 'shuffle', ...(canPlayThree(presentCount, teamSize) ? ['three'] : [])]
  const names = (ids) => ids.map((id) => byId[id]?.name).filter(Boolean).join(', ')

  if (later) {
    return (
      <div className="card empty">
        <strong>{t('match.laterStarted', { num: later.num })}</strong>
        <a className="btn" href={`#/match/${later.id}`}>{t('match.toMatch', { num: later.num })}</a>
      </div>
    )
  }

  function pick(next, stay = stays) {
    const s = data.suggestion
    setMode(next)
    setError('')
    if (next === 'turns') {
      const here = [...s.team_a, ...s.team_b, ...s.bench]
      const x = nextThree({
        match: data.match, presentIds: here, playersById: Object.fromEntries(data.players.map((p) => [p.id, p])),
        tonightMatches: data.matches, stays: stay ?? undefined,
      })
      setTurn(x)
      return setGroups({ a: x.team_a, b: x.team_b, bench: x.bench })
    }
    if (next === 'three') {
      const arrived = new Map(data.attendance.map((a) => [a.player_id, a.arrived_at]))
      const here = new Set([...s.team_a, ...s.team_b, ...s.bench])
      const list = data.players.filter((p) => here.has(p.id)).map((p) => ({ ...p, night_id: data.match.night_id, arrived_at: arrived.get(p.id) }))
      setShuffling(true)
      return splitThree(list, (bench) => api.makeTeams(data.match.night_id, bench)).then(
        (teams) => setGroups(orderThree(teams, list, data.matches)),
        () => setError(t('match.splitFailed')),
      ).finally(() => setShuffling(false))
    }
    if (next === 'rotate') return setGroups({ a: s.team_a, b: s.team_b, bench: s.bench })
    // Everyone here tonight (the rotation's answer has them all).
    const present = new Set([...s.team_a, ...s.team_b, ...s.bench])
    const a = data.match.team_a.filter((id) => present.has(id))
    const b = data.match.team_b.filter((id) => present.has(id))
    const bench = [...present].filter((id) => !a.includes(id) && !b.includes(id))
    if (next === 'same') return setGroups({ a, b, bench })
    // A new balanced split of the same players; newcomers keep waiting.
    setShuffling(true)
    api.makeTeams(data.match.night_id, bench).then(
      (x) => setGroups({ a: x.a, b: x.b, bench }),
      () => setError(t('match.splitFailed')),
    ).finally(() => setShuffling(false))
  }

  const start = async () => {
    setStarting(true)
    try {
      const m = await api.createMatch({ night_id: match.night_id, num: match.num + 1, team_a: groups.a, team_b: groups.b, bench: groups.bench })
      writeManaging(m.id) // whoever starts the match runs it
      // The same teams once more doesn't change how the day goes.
      writeStyle(m.id, three || (mode === 'same' && threeDay(match)) ? 'three' : 'rotate')
      go(`/match/${m.id}`)
    } catch {
      setError(t('match.newAlreadyStarted'))
      setStarting(false)
    }
  }

  return (
    <>
      <div className="field">
        <span className="muted small">{t('match.nextMode.title')}</span>
        <div className={`view-toggle ${modes.length === 4 ? 'four' : 'three'}`}>
          {modes.map((x) => (
            <button key={x} className={mode === x ? 'on' : ''} aria-pressed={mode === x} disabled={shuffling} onClick={() => pick(x)}>
              {t(`match.nextMode.${x === 'rotate' && threeDay(match) ? 'rotateTwo' : x}`)}
            </button>
          ))}
        </div>
        <small className="muted">{shuffling ? t('match.nextMode.shuffling') : t(`match.nextMode.${mode}Hint`)}</small>
      </div>

      {mode === 'turns' && match.winner === 'draw' && (
        <div className="field">
          <span className="muted small">{t('match.three.whoStays')}</span>
          <div className="view-toggle">
            {['a', 'b'].map((side) => (
              <button key={side} className={swap.stays === side ? 'on' : ''} aria-pressed={swap.stays === side}
                onClick={() => { setStays(side); pick('turns', side) }}>
                {TEAM[side].name}
              </button>
            ))}
          </div>
        </div>
      )}

      {(mode === 'rotate' || mode === 'turns') && <div className="swap-summary card">
        <div>
          <h3>{t('match.leaving', { team: TEAM[loser].name })}</h3>
          <div className="face-row">
            {swap.leaving.length === 0 && <span className="muted">{t('match.nobodyLeaving')}</span>}
            {swap.leaving.map((id) => byId[id] && (
              <span key={id} className="face out"><Avatar player={byId[id]} size={36} /><small>{byId[id].name}</small></span>
            ))}
          </div>
        </div>
        <Icon name="swap" size={26} className="swap-icon" />
        <div>
          <h3>{t('match.entering')}</h3>
          <div className="face-row">
            {swap.entering.length === 0 && <span className="muted">—</span>}
            {swap.entering.map((id) => byId[id] && (
              <span key={id} className="face in"><Avatar player={byId[id]} size={36} /><small>{byId[id].name}</small></span>
            ))}
          </div>
        </div>
      </div>}
      {mode === 'rotate' && <p className="muted small">{t('match.rotationNote')}</p>}
      {mode === 'turns' && turn && (
        <>
          {['a', 'b', 'bench'].map((to) => {
            const ids = turn.moved.filter((x) => x.to === to).map((x) => x.id)
            // His team goes off and he stays in the same bibs, filling in for the team that comes in.
            const stay = to === 'bench' ? [] : ids.filter((id) => match[`team_${to}`].includes(id))
            const move = ids.filter((id) => !stay.includes(id))
            return (
              <Fragment key={to}>
                {stay.length > 0 && <p className="note">{t('match.three.fillsIn', { names: names(stay), team: TEAM[to].name })}</p>}
                {move.length > 0 && (
                  <p className="note">{to === 'bench'
                    ? t('match.three.movedWaiting', { names: names(move) })
                    : t('match.three.moved', { names: names(move), team: TEAM[to].name })}</p>
                )}
              </Fragment>
            )
          })}
          {turn.joined.length > 0 && <p className="note">{t('match.three.joined', { names: names(turn.joined) })}</p>}
        </>
      )}

      <div className="view-toggle">
        <button className={view === 'pitch' ? 'on' : ''} onClick={() => setView('pitch')}>{t('match.viewPitch')}</button>
        <button className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')}>{t('match.viewEdit')}</button>
      </div>
      {view === 'pitch' ? (
        <Lineup teamA={groups.a} teamB={groups.b} teamC={three ? groups.bench : null} byId={byId} />
      ) : (
        <TeamBoard groups={groups} playersById={byId} onChange={setGroups} editable={member} marks={mode === 'rotate' || mode === 'turns' ? marks : {}} three={three} />
      )}

      {error && <p className="err">{error}</p>}
      {member && (
        <button className="btn big" onClick={start} disabled={starting || shuffling}>
          <Icon name="play" size={20} /> {t('match.startNum', { num: match.num + 1 })}
        </button>
      )}
    </>
  )
}
