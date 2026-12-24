import { TEAM } from '../lib/teamsMeta'
import { t } from '../i18n'

// One line in a list of matches: "משחק 2 · כחול 3 – 1 כתום" / "Game 2 · Blue 3 – 1 Orange".
// lacks: point out that its winning goal was never marked (admins, who can add it).
export default function MatchRow({ match, goals, lacks = false }) {
  const a = goals.filter((g) => g.match_id === match.id && g.team === 'a').length
  const b = goals.filter((g) => g.match_id === match.id && g.team === 'b').length
  return (
    <a className="match-row" href={`#/match/${match.id}`}>
      <span className="match-num">{t('match.num', { num: match.num })}</span>
      <span className={`side${match.winner === 'a' ? ' won' : ''}`} style={{ '--c': TEAM.a.color }}>
        {TEAM.a.short} <b>{a}</b>
      </span>
      <span className="dash">–</span>
      <span className={`side${match.winner === 'b' ? ' won' : ''}`} style={{ '--c': TEAM.b.color }}>
        <b>{b}</b> {TEAM.b.short}
      </span>
      <span className="match-state">{match.status === 'live' ? <span className="live-dot">{t('match.liveTag')}</span> : lacks ? <span role="img" aria-label={t('match.lacksGoal')}>⚠️</span> : '🏁'}</span>
    </a>
  )
}
