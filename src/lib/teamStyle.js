// How the day is going, remembered on the phone that started the match: 'three' (whole teams take
// turns) or 'rotate' (two teams, players take turns). Other phones work it out from the teams' sizes.
const KEY = 'team-style'

export function readStyle(matchId) {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    return saved?.match === matchId ? saved.style : null
  } catch {
    return null
  }
}

export function writeStyle(matchId, style) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ match: matchId, style }))
  } catch {
    // private mode: the sizes decide
  }
}
