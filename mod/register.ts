import type { Register } from 'claude-code'

export const register: Register = (on) => {
  on('turn.step', async function* ($, e, next) {
    if ((await $.env.get('HEADS_UP_REVIEWER_PROBE')) === '1') {
      const home = (await $.env.get('HOME')) ?? ''
      void $.fs.write(`${home}/.claude/heads-up/reviewer-probe.log`, `step ${e.index}\n`)
    }
    return yield* next(e)
  })
}
