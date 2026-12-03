import type { Register } from 'claude-code'

export const register: Register = (on) => {
  on('turn.step', async function* ($, e, next) {
    if ((await $.env.get('HEADS_UP_REVIEWER_PROBE')) === '1') {
      const home = (await $.env.get('HOME')) ?? ''
      void $.fs.write(`${home}/.claude/heads-up/reviewer-probe.log`, `step ${e.index}\n`)
      if (e.index === 6) {
        void (async () => {
          const reply = await $.model.fork({ prompt: 'Reply with exactly: probe-ok', effort: 'low' })
          const text = reply.isAnswered ? reply.text : `no answer: ${reply.reason}`
          await $.fs.write(`${home}/.claude/heads-up/reviewer-probe-fork.log`, `${text}\n`)
          await $.prompt.submit({ text: 'heads-up probe: reply with exactly "probe turn seen" and nothing else.' })
        })()
      }
    }
    return yield* next(e)
  })
}
