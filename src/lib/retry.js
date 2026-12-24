// Asks again and again until there is an answer (at the pitch, "no signal" is not "no").
// onSilence runs after each try that got none. Returns a function that stops asking.
export function untilAnswered(ask, onAnswer, onSilence = () => {}, every = 3000) {
  let stopped = false
  let timer
  const go = () =>
    ask().then(
      (x) => !stopped && onAnswer(x),
      () => {
        if (stopped) return
        onSilence()
        timer = setTimeout(go, every)
      },
    )
  go()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
