import type { EngineInterface, Register } from 'claude-code'
import { frame, quoted } from './frame'
import { logEntry } from './log'
import type {} from './types'

// ADR-009: Claude Code's own rhythm, kept as our own constant.
const CHECK_EVERY = 6

const QUESTION = `Pause the task for a moment and look back over this conversation as a careful colleague would.
Is there one problem the person should know about right now that the agent has not told them? For example: a bug,
a claim made without checking it or stated more strongly than the evidence, a step skipped or done differently than
asked, a risk taken, a side effect, work left unsaved or unpushed, or a test result misread.
A task that is simply still under way (steps not run yet, a plan, work in progress) is not a heads-up.
If there is a problem, answer with that one thing in two or three plain sentences addressed to the person.
If there is nothing worth interrupting them for, answer with exactly: NOTHING`

const NOTHING = 'NOTHING'

// The relay's retention and its per-run cap on pruned entries.
const CLAIM_DAYS = 30
const MAX_PRUNE_ENTRIES = 2000

/** ADR-007: T3 Code sessions only; HEADS_UP=off (any case, spaces trimmed) turns it off, as for the relay. */
async function isOn($: EngineInterface): Promise<boolean> {
  if ((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) !== 't3-code') return false
  return (await $.env.get('HEADS_UP'))?.trim().toLowerCase() !== 'off'
}

const reportedTurn = { plugin: 'heads-up', key: 'reportedTurn' } as const
const isChecking = { plugin: 'heads-up', key: 'isChecking' } as const
const reported = { plugin: 'heads-up', key: 'reported' } as const

/** ADR-009: one heads-up per turn, and no check while the last one is still open. */
async function mayCheck($: EngineInterface, turnId: string): Promise<boolean> {
  if ((await $.state.get(isChecking)).value) return false
  return (await $.state.get(reportedTurn)).value !== turnId
}

/** The relay's state folder: HEADS_UP_STATE_DIR when set, else ~/.claude/heads-up; undefined when not absolute. */
async function stateDir($: EngineInterface): Promise<string | undefined> {
  const setting = (await $.env.get('HEADS_UP_STATE_DIR'))?.trim()
  const dir = setting || `${(await $.env.get('HOME')) ?? ''}/.claude/heads-up`
  return dir.startsWith('/') ? dir : undefined
}

/** ADR-011: with two copies installed, the first to claim a step checks it. A claim that cannot be written skips it. */
async function claim($: EngineInterface, turnId: string, index: number): Promise<boolean> {
  const dir = await stateDir($)
  if (!dir) return false
  try {
    const sessionId = await $.session.id()
    const result = await $.fs.write(`${dir}/reviewer/${sessionId}-${turnId}-${index}`, '', { ifVersion: 0 })
    return Boolean(result?.isSet)
  } catch {
    return false
  }
}

/** Removes step claims older than CLAIM_DAYS. Best effort: a failure leaves them for the next session. */
async function pruneClaims($: EngineInterface): Promise<void> {
  try {
    const dir = await stateDir($)
    if (!dir) return
    const cutoff = (await $.clock.now()) - CLAIM_DAYS * 24 * 60 * 60 * 1000
    const entries = (await $.fs.list(`${dir}/reviewer`)).slice(0, MAX_PRUNE_ENTRIES)
    for (const entry of entries) {
      const path = `${dir}/reviewer/${entry.name}`
      const stat = await $.fs.stat(path)
      if (stat.kind === 'file' && !stat.isLink && stat.mtimeMs < cutoff) await $.fs.remove(path)
    }
  } catch {
    // No reviewer folder yet, or it cannot be read: nothing to prune.
  }
}

/** Forks the question and reports a new finding. Answers the log's outcome, usage included. */
async function askAndReport($: EngineInterface, turnId: string): Promise<string> {
  const reply = await $.model.fork({ prompt: QUESTION, effort: 'low' })
  if (!reply.isAnswered) return `no answer: ${reply.reason}`
  const usage = `in ${reply.usage.input_tokens} out ${reply.usage.output_tokens}`
  const finding = reply.text.trim()
  if (finding === '' || finding === NOTHING) return `nothing · ${usage}`
  const line = quoted(finding)
  const seen = (await $.state.get(reported)).value ?? []
  if (seen.includes(line)) return `repeat, not reported · ${usage}`
  await $.state.set(reported, [...seen, line])
  await $.state.set(reportedTurn, turnId)
  await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: frame(finding) }] } })
  return `reported · ${usage}\n  > ${line}`
}

/**
 * Claims the step, forks the question and logs the outcome. A finding is appended for the agent's next
 * model request (ADR-010 amended).
 */
async function check($: EngineInterface, turnId: string, index: number): Promise<void> {
  const dir = await stateDir($)
  if (!dir || !(await claim($, turnId, index))) return
  let outcome = 'error'
  await $.state.set(isChecking, true)
  try {
    outcome = await askAndReport($, turnId)
  } catch {
    // A fork or delivery that fails is logged, never shown: the session goes on as if no check ran (US-004).
  } finally {
    await $.state.set(isChecking, false)
  }
  const time = new Date(await $.clock.now()).toISOString()
  await logEntry($, dir, `${time} · session ${await $.session.id()} · ${turnId} step ${index} · ${outcome}`)
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    void pruneClaims($)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const isDue = !e.agentId && e.index > 0 && e.index % CHECK_EVERY === 0
    if (isDue && (await isOn($)) && (await mayCheck($, e.turnId))) {
      void check($, e.turnId, e.index).catch(() => {})
    }
    return yield* next(e)
  })
}
