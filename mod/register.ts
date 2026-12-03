import type { EngineInterface, Register } from 'claude-code'

// ADR-009: Claude Code's own rhythm, kept as our own constant.
const CHECK_EVERY = 6

const QUESTION = `Pause the task for a moment and look back over this conversation as a careful colleague would.
Is there one thing the person should know right now that the agent has not told them? For example: a claim
made without checking it, a step skipped or done differently than asked, a risk taken, a side effect, work
left unsaved or unpushed, or a test result misread.
If there is, answer with that one thing in two or three plain sentences addressed to the person.
If there is nothing worth interrupting them for, answer with exactly: NOTHING`

/** ADR-007: T3 Code sessions only; HEADS_UP=off (any case, spaces trimmed) turns it off, as for the relay. */
async function isOn($: EngineInterface): Promise<boolean> {
  if ((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) !== 't3-code') return false
  return (await $.env.get('HEADS_UP'))?.trim().toLowerCase() !== 'off'
}

export const register: Register = (on) => {
  on('turn.step', async function* ($, e, next) {
    const isDue = !e.agentId && e.index > 0 && e.index % CHECK_EVERY === 0
    if (isDue && (await isOn($))) {
      void $.model.fork({ prompt: QUESTION, effort: 'low' })
    }
    return yield* next(e)
  })
}
