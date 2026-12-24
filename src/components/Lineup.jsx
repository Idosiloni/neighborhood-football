import { useState } from 'react'
import { formation } from '../lib/lineup'
import { TEAM } from '../lib/teamsMeta'
import Avatar from './Avatar'
import { t } from '../i18n'

function Spot({ player, side, i = 0, star = false }) {
  return (
    <div className={`spot side-${side}${star ? ' star' : ''}`} style={{ '--i': i }}>
      <Avatar player={player} size={46} />
      <span>{player.name}</span>
    </div>
  )
}

// The team drawn on a pitch in its formation, attack at the top. Switch between the two teams.
// deal: players fly in one by one, from the keeper forward (when teams were just made).
// teamC: the third team of a three-team day (the one waiting), as a third tab.
export default function Lineup({ teamA, teamB, teamC = null, byId, deal = false }) {
  const [side, setSide] = useState('a')
  const teams = { a: teamA, b: teamB, ...(teamC && { c: teamC }) }
  const shown = teams[side] ? side : 'a'
  return (
    <div className="lineup">
      <div className={`lineup-tabs${teamC ? ' three' : ''}`} role="tablist">
        {Object.keys(teams).map((s) => (
          <button key={s} role="tab" aria-selected={shown === s} className={`side-${s}${shown === s ? ' on' : ''}`} onClick={() => setSide(s)}>
            {s === 'c' ? t('match.three.waitingTeam') : TEAM[s].name}
            {teamC && <span className="count"> {teams[s].length}</span>}
          </button>
        ))}
      </div>
      <Pitch key={shown} ids={teams[shown]} byId={byId} side={shown} deal={deal} />
    </div>
  )
}

// One team on the pitch. side: 'a' / 'b' (bib colors), 'c' (waiting, no bibs yet) or 'week' (Team of the Week).
// A team without a keeper shows "rotating in goal", except the Team of the Week (just no keeper).
export function Pitch({ ids, byId, side, deal = false, star = null }) {
  const f = formation(ids, byId)
  const order = new Map([f.keeper, ...f.rows.def, ...f.rows.mid, ...f.rows.att].filter(Boolean).map((p, i) => [p.id, i]))
  const spot = (p) => <Spot key={p.id} player={p} side={side} i={order.get(p.id)} star={p.id === star} />
  return (
    <div className={`pitch${deal ? ' dealing' : ''}`}>
      <div className="pitch-lines" aria-hidden="true" />
      {['att', 'mid', 'def'].map((row) => (
        <div key={row} className="pitch-row">{f.rows[row].map(spot)}</div>
      ))}
      <div className="pitch-row keeper">
        {f.keeper ? spot(f.keeper) : side !== 'week' && (
          <div className="spot rotating">
            <span className="rotating-glove">🧤</span>
            <span>{t('match.rotatingKeeper')}</span>
          </div>
        )}
      </div>
      <span className="pitch-label" dir="ltr">{f.label}</span>
    </div>
  )
}
