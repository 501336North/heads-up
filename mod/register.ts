import type { EngineInterface, Register } from 'claude-code'
import { frame, quoted } from './frame'
import { dropOldEntries, logEntry } from './log'
import type {} from './types'

// ADR-009: Claude Code's own rhythm, kept as our own constant.
const CHECK_EVERY = 6

const QUESTION = `Pause the task for a moment and look back over this conversation as a careful colleague would.
Is there one problem the person should know about right now that the agent has not told them? For example: a bug,
a claim made without checking it or stated more strongly than the evidence, a step skipped or done differently than
asked, a risk taken, a side effect, work left unsaved or unpushed, or a test result misread.
A task that is simply still under way (steps not run yet, a plan, work in progress) is not a heads-up.
If there is a problem, answer with that one thing in two or three plain sentences addressed to the person.
If there is nothing worth interrupting them for, answer with exactly: NOTHING
You have no tools: answer straight away without thinking it over.`

const NOTHING = 'NOTHING'

// The relay's retention and its per-run cap on pruned entries.
const CLAIM_DAYS = 30
const MAX_PRUNE_ENTRIES = 2000
// What a claim's name looks like: <session>-<turn>-<step>.
const CLAIM_NAME = /^[A-Za-z0-9_-]+-\d+$/
// Ids become part of a claim's file name, so only plain ids are claimed (as in the relay).
const PLAIN_ID = /^[A-Za-z0-9_-]+$/

/** ADR-007: T3 Code sessions only; HEADS_UP=off (any case, spaces trimmed) turns it off, as for the relay. */
async function isOn($: EngineInterface): Promise<boolean> {
  if ((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) !== 't3-code') return false
  return (await $.env.get('HEADS_UP'))?.trim().toLowerCase() !== 'off'
}

const reportedTurn = { plugin: 'heads-up', key: 'reportedTurn' } as const
const checkStartedAt = { plugin: 'heads-up', key: 'checkStartedAt' } as const
const reported = { plugin: 'heads-up', key: 'reported' } as const

// A check open longer than this is taken as stuck and no longer blocks new ones.
const STUCK_MS = 5 * 60 * 1000

/** ADR-009: one heads-up per turn, and no check while the last one is still open (and not stuck). */
async function mayCheck($: EngineInterface, turnId: string): Promise<boolean> {
  const startedAt = (await $.state.get(checkStartedAt)).value ?? 0
  if (startedAt > 0 && (await $.clock.now()) - startedAt < STUCK_MS) return false
  return (await $.state.get(reportedTurn)).value !== turnId
}

// The relay's mark on a state folder: a HEADS_UP_STATE_DIR override is adopted only when it holds this file.
const STATE_SENTINEL = '.heads-up-state'

/**
 * The relay's state folder: HEADS_UP_STATE_DIR when set and marked with STATE_SENTINEL (a regular file), else ~/.claude/heads-up;
 * undefined with no HOME, when not absolute, or for an unmarked override.
 */
async function stateDir($: EngineInterface): Promise<string | undefined> {
  const setting = (await $.env.get('HEADS_UP_STATE_DIR'))?.trim()
  const home = await $.env.get('HOME')
  const dir = setting || (home ? `${home}/.claude/heads-up` : '')
  if (!dir.startsWith('/')) return undefined
  return !setting || (await isPlainFile($, `${dir}/${STATE_SENTINEL}`)) ? dir : undefined
}

/** Whether `path` is a regular file, never a link; false when it is missing or cannot be read. */
async function isPlainFile($: EngineInterface, path: string): Promise<boolean> {
  try {
    const stat = await $.fs.stat(path)
    return stat.kind === 'file' && !stat.isLink
  } catch {
    return false
  }
}

/** Whether `path` is a real directory, never a link. */
async function isDir($: EngineInterface, path: string): Promise<boolean> {
  const stat = await $.fs.stat(path)
  return stat.kind === 'dir' && !stat.isLink
}

/** Whether `path` is missing (a write creates it) or a real directory, never a link or a file. */
async function isMissingOrDir($: EngineInterface, path: string): Promise<boolean> {
  try {
    return await isDir($, path)
  } catch (error) {
    return error instanceof Error && / failed: ENOENT$/.test(error.message)
  }
}

/**
 * ADR-011: with two copies installed, the first to claim a step checks it. A claim that cannot be written, or for ids
 * that are not plain, skips it.
 */
async function claim($: EngineInterface, turnId: string, index: number): Promise<boolean> {
  const dir = await stateDir($)
  if (!dir) return false
  try {
    const sessionId = await $.session.id()
    if (!PLAIN_ID.test(sessionId) || !PLAIN_ID.test(turnId)) return false
    if (!(await isMissingOrDir($, dir)) || !(await isMissingOrDir($, `${dir}/reviewer`))) return false
    const result = await $.fs.write(`${dir}/reviewer/${sessionId}-${turnId}-${index}`, '', { ifVersion: 0 })
    return Boolean(result?.isSet)
  } catch {
    return false
  }
}

/** Removes `path` when it is a regular file (never a link) last changed before `cutoff`. */
async function removeIfOld($: EngineInterface, path: string, cutoff: number): Promise<void> {
  const stat = await $.fs.stat(path)
  if (stat.kind === 'file' && !stat.isLink && stat.mtimeMs < cutoff) await $.fs.remove(path)
}

/**
 * Removes step claims older than CLAIM_DAYS: regular files named like a claim, in a state and reviewer folder that are
 * real directories (never links), a rotated reviewer.log.1 as old, and log entries older than 30 days. Best effort: a failure leaves them for the next
 * session.
 */
async function pruneClaims($: EngineInterface): Promise<void> {
  try {
    const dir = await stateDir($)
    if (!dir) return
    const cutoff = (await $.clock.now()) - CLAIM_DAYS * 24 * 60 * 60 * 1000
    if (!(await isDir($, dir))) return
    await removeIfOld($, `${dir}/reviewer.log.1`, cutoff).catch(() => {})
    await dropOldEntries($, dir)
    if (!(await isDir($, `${dir}/reviewer`))) return
    const entries = (await $.fs.list(`${dir}/reviewer`)).slice(0, MAX_PRUNE_ENTRIES)
    for (const entry of entries) {
      if (!CLAIM_NAME.test(entry.name)) continue
      await removeIfOld($, `${dir}/reviewer/${entry.name}`, cutoff)
    }
  } catch {
    // No reviewer folder yet, or it cannot be read: nothing to prune.
  }
}

/**
 * Forks the question and reports a new finding. A finding counts as reported only once its append is stored, so one that
 * is refused or fails is tried again at a later check. Answers the log's outcome, usage included.
 */
async function askAndReport($: EngineInterface, turnId: string): Promise<string> {
  // No effort named, so the fork reads the main thread's cache entry rather than writing a new one; QUESTION asks
  // for haste instead.
  const reply = await $.model.fork({ prompt: QUESTION })
  if (!reply.isAnswered) return `no answer: ${reply.reason}`
  const { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens } = reply.usage
  const usage = `in ${input_tokens} out ${output_tokens} cache read ${cache_read_input_tokens ?? 0} write ${cache_creation_input_tokens ?? 0}`
  // Decided on the line as quoted, so invisible characters cannot make a nothing reply count as a finding.
  const line = quoted(reply.text)
  if (line === '' || line === NOTHING) return `nothing · ${usage}`
  const seen = (await $.state.get(reported)).value ?? []
  if (seen.includes(line)) return `repeat, not reported · ${usage}`
  const appended = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text: frame(reply.text) }] } })
  if (appended.deny !== undefined) return `not delivered · ${usage}`
  await $.state.set(reported, [...seen, line])
  await $.state.set(reportedTurn, turnId)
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
  const startedAt = await $.clock.now()
  await $.state.set(checkStartedAt, startedAt)
  try {
    outcome = await askAndReport($, turnId)
  } catch {
    // A fork or delivery that fails is logged, never shown: the session goes on as if no check ran (US-004).
  } finally {
    // A check that finishes after STUCK_MS may have a newer check running, so it leaves the start time alone.
    // No read of the state here: every read of one dispatch sees the moment before this check started.
    if ((await $.clock.now()) - startedAt < STUCK_MS) await $.state.set(checkStartedAt, 0)
  }
  const time = new Date(await $.clock.now()).toISOString()
  await logEntry($, dir, `${time} · session ${await $.session.id()} · ${turnId} step ${index} · ${outcome}`)
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    if (await isOn($)) void pruneClaims($)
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
