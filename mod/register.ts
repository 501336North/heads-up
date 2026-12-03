import type { Register } from 'claude-code'

// ADR-009: Claude Code's own rhythm, kept as our own constant.
const CHECK_EVERY = 6

const QUESTION = `Pause the task for a moment and look back over this conversation as a careful colleague would.
Is there one thing the person should know right now that the agent has not told them? For example: a claim
made without checking it, a step skipped or done differently than asked, a risk taken, a side effect, work
left unsaved or unpushed, or a test result misread.
If there is, answer with that one thing in two or three plain sentences addressed to the person.
If there is nothing worth interrupting them for, answer with exactly: NOTHING`

export const register: Register = (on) => {
  on('turn.step', async function* ($, e, next) {
    if (e.index > 0 && e.index % CHECK_EVERY === 0) {
      void $.model.fork({ prompt: QUESTION, effort: 'low' })
    }
    return yield* next(e)
  })
}
