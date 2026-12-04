/**
 * @behavior With heads-up installed twice (on its own and inside OSS), each step is checked once, not twice
 * @business-rule The first copy to claim a step checks it; the state folder follows the relay's rule
 * @user-story US-006 (AC-006.3)
 */
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { DAY, fakeEngine, NOW, runTurn, settle, T3_ENV, type World } from './test-engine'

test('should not fork when the other copy already claimed the step', async ($, on) => {
  const world = fakeEngine(on)
  world.files.set('/home/test/.claude/heads-up/reviewer/session-1-turn-1-6', '')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
})

test('should claim the step under HEADS_UP_STATE_DIR when it holds the relay marker file', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: '/state' })
  world.files.set('/state/.heads-up-state', '')
  await runTurn($, 'turn-1', 7)
  expect(world.files.has('/state/reviewer/session-1-turn-1-6')).toBe(true)
  expect(world.forks.length).toBe(1)
})

/**
 * @behavior A mistyped HEADS_UP_STATE_DIR (home, a shared folder) never gets heads-up's files written into it
 * @business-rule As in the relay, an override folder is used only when it holds the relay's marker file
 * `.heads-up-state`; without it there is no state folder, so no claim, no check, no log and no clean-up
 */
test('should not claim, check or log when HEADS_UP_STATE_DIR has no relay marker file', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: '/state' })
  world.files.set('/state/notes.txt', '')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
  expect([...world.files.keys()]).toEqual(['/state/notes.txt'])
})

/**
 * @behavior A marker that is not a plain file never makes a folder heads-up's state folder
 * @business-rule As in the relay, the `.heads-up-state` marker counts only when it is a regular file (never a folder,
 * never a link); otherwise there is no state folder, so no claim, no check and nothing written
 */
test('should not claim, check or write when the relay marker under HEADS_UP_STATE_DIR is a folder', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: '/state' })
  world.files.set('/state/.heads-up-state/inner', '')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
  expect([...world.files.keys()]).toEqual(['/state/.heads-up-state/inner'])
})

test('should not claim, check or write when the relay marker under HEADS_UP_STATE_DIR is a symbolic link', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: '/state' })
  world.files.set('/state/.heads-up-state', '')
  world.links.add('/state/.heads-up-state')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
  expect([...world.files.keys()]).toEqual(['/state/.heads-up-state'])
})

test('should skip the check when the claim cannot be written', async ($, on) => {
  const world = fakeEngine(on)
  world.isReadOnly = true
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
})

test('should skip the check when the state folder is relative, as the relay refuses one', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: 'relative/dir' })
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
  expect(world.files.size).toBe(0)
})

test('should remove claims older than 30 days when a session starts, and keep newer ones', async ($, on) => {
  const world = fakeEngine(on)
  const dir = '/home/test/.claude/heads-up/reviewer'
  world.files.set(`${dir}/session-0-turn-1-6`, '')
  world.mtimes.set(`${dir}/session-0-turn-1-6`, NOW - 31 * DAY)
  world.files.set(`${dir}/session-0-turn-2-6`, '')
  world.mtimes.set(`${dir}/session-0-turn-2-6`, NOW - 29 * DAY)
  await startSession($)
  expect(world.files.has(`${dir}/session-0-turn-1-6`)).toBe(false)
  expect(world.files.has(`${dir}/session-0-turn-2-6`)).toBe(true)
})

/**
 * @behavior Cleaning up old claims never deletes anything else, wherever a link may lead
 * @business-rule Only regular files named like a claim are removed, and only from a real reviewer folder (never
 * through a symbolic link to somewhere else)
 */
const STATE = '/home/test/.claude/heads-up'
const OLD_CLAIM = `${STATE}/reviewer/session-0-turn-1-6`

async function startSession($: Engine): Promise<void> {
  await $.session.start({ cwd: '/work', surface: null, isInteractive: false } as never)
  await settle()
}

function withOld(world: World, path: string): void {
  world.files.set(path, '')
  world.mtimes.set(path, NOW - 31 * DAY)
}

test('should remove nothing when the reviewer folder is a symbolic link', async ($, on) => {
  const world = fakeEngine(on)
  withOld(world, OLD_CLAIM)
  world.links.add(`${STATE}/reviewer`)
  await startSession($)
  expect(world.files.has(OLD_CLAIM)).toBe(true)
})

test('should remove nothing when the state folder is a symbolic link', async ($, on) => {
  const world = fakeEngine(on)
  withOld(world, OLD_CLAIM)
  world.links.add(STATE)
  await startSession($)
  expect(world.files.has(OLD_CLAIM)).toBe(true)
})

test('should keep an old file that is not named like a claim', async ($, on) => {
  const world = fakeEngine(on)
  withOld(world, `${STATE}/reviewer/notes.txt`)
  withOld(world, OLD_CLAIM)
  await startSession($)
  expect(world.files.has(`${STATE}/reviewer/notes.txt`)).toBe(true)
  expect(world.files.has(OLD_CLAIM)).toBe(false)
})

/**
 * @behavior A check never writes outside its reviewer folder, whatever the session or turn is called
 * @business-rule Ids become part of a file name, so only plain ids (letters, digits, _ and -) are claimed and checked
 */
test('should not claim or check a turn whose id is not plain', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, '../x', 7)
  expect(world.forks.length).toBe(0)
  expect(world.files.size).toBe(0)
})

test('should not claim or check in a session whose id is not plain', async ($, on) => {
  const world = fakeEngine(on)
  world.sessionId = '../../escape'
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
  expect(world.files.size).toBe(0)
})

/**
 * @behavior With no home folder known, the check never writes at the root of the disk
 * @business-rule No HEADS_UP_STATE_DIR and no HOME (unset or empty) means no state folder, so no claim and no check
 */
for (const home of [undefined, '', '  ']) {
  test(`should not claim or check when HOME is ${JSON.stringify(home) ?? 'unset'} and no state folder is set`, async ($, on) => {
    const world = fakeEngine(on, { CLAUDE_CODE_ENTRYPOINT: 't3-code', HOME: home })
    await runTurn($, 'turn-1', 7)
    expect(world.forks.length).toBe(0)
    expect(world.files.size).toBe(0)
  })
}

/**
 * @behavior Where the check does not run, starting a session leaves heads-up's files alone
 * @business-rule Claims are pruned only in a T3 session with heads-up on
 */
for (const env of [{ ...T3_ENV, CLAUDE_CODE_ENTRYPOINT: 'cli' }, { ...T3_ENV, HEADS_UP: 'off' }]) {
  test(`should remove nothing when a session starts with ${JSON.stringify(env)}`, async ($, on) => {
    const world = fakeEngine(on, env)
    withOld(world, OLD_CLAIM)
    await startSession($)
    expect(world.files.has(OLD_CLAIM)).toBe(true)
  })
}

/**
 * @behavior A claim is never written through a symbolic link, so a check can never create files somewhere else
 * @business-rule Before claiming, the state and reviewer folders must each be missing or a real directory (never a
 * link, never a file); otherwise the step is not claimed and not checked
 */
test('should not claim or check when the reviewer folder is a symbolic link', async ($, on) => {
  const world = fakeEngine(on)
  world.links.add(`${STATE}/reviewer`)
  await runTurn($, 'turn-1', 7)
  expect(world.files.has(`${STATE}/reviewer/session-1-turn-1-6`)).toBe(false)
  expect(world.forks.length).toBe(0)
})

test('should not claim or check when the state folder is a symbolic link', async ($, on) => {
  const world = fakeEngine(on)
  world.links.add(STATE)
  await runTurn($, 'turn-1', 7)
  expect(world.files.has(`${STATE}/reviewer/session-1-turn-1-6`)).toBe(false)
  expect(world.forks.length).toBe(0)
})

test('should not claim or check when the reviewer folder is a file', async ($, on) => {
  const world = fakeEngine(on)
  world.files.set(`${STATE}/reviewer`, '')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
})

/**
 * @behavior The rotated reviewer log does not stay on disk forever
 * @business-rule When a session starts, reviewer.log.1 is removed once it is older than 30 days, and only when it is a
 * regular file (never a link)
 */
const OLD_LOG = `${STATE}/reviewer.log.1`

test('should remove a rotated log older than 30 days when a session starts', async ($, on) => {
  const world = fakeEngine(on)
  withOld(world, OLD_LOG)
  await startSession($)
  expect(world.files.has(OLD_LOG)).toBe(false)
})

test('should keep a rotated log newer than 30 days', async ($, on) => {
  const world = fakeEngine(on)
  world.files.set(OLD_LOG, '')
  world.mtimes.set(OLD_LOG, NOW - 29 * DAY)
  await startSession($)
  expect(world.files.has(OLD_LOG)).toBe(true)
})

test('should keep an old rotated log that is a symbolic link', async ($, on) => {
  const world = fakeEngine(on)
  withOld(world, OLD_LOG)
  world.links.add(OLD_LOG)
  await startSession($)
  expect(world.files.has(OLD_LOG)).toBe(true)
})

/**
 * @behavior Findings in the reviewer logs are kept for 30 days only, even when no new check writes the log
 * @business-rule When a session starts, entries older than 30 days are dropped from reviewer.log and reviewer.log.1
 * (newer entries kept), and only from a regular file (never a link) in a real state folder
 */
const LOG = `${STATE}/reviewer.log`
const oldTime = new Date(NOW - 31 * DAY).toISOString()
const recentTime = new Date(NOW - 29 * DAY).toISOString()
const MIXED_LOG = `${oldTime} · session old-1 · reported\n  > old finding\n${recentTime} · session recent-1 · nothing\n`

for (const path of [LOG, OLD_LOG]) {
  test(`should drop entries older than 30 days from ${path.split('/').pop()} when a session starts, keeping newer ones`, async ($, on) => {
    const world = fakeEngine(on)
    world.files.set(path, MIXED_LOG)
    world.mtimes.set(path, NOW - DAY)
    await startSession($)
    expect(world.files.get(path)).toBe(`${recentTime} · session recent-1 · nothing\n`)
  })

  test(`should not rewrite ${path.split('/').pop()} at session start when no entry is old`, async ($, on) => {
    // A rewrite with nothing to drop could only lose a line another session writes at that moment.
    const world = fakeEngine(on)
    world.files.set(path, `${recentTime} · session recent-1 · nothing\n`)
    world.mtimes.set(path, NOW - DAY)
    await startSession($)
    expect(world.writes.includes(path)).toBe(false)
  })

  test(`should leave ${path.split('/').pop()} alone when it is a symbolic link`, async ($, on) => {
    const world = fakeEngine(on)
    world.files.set(path, MIXED_LOG)
    world.mtimes.set(path, NOW - DAY)
    world.links.add(path)
    await startSession($)
    expect(world.files.get(path)).toBe(MIXED_LOG)
  })
}
