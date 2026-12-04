/**
 * @behavior A long turn gets at most one heads-up, and checks never pile up on each other
 * @business-rule Claude Code's own rhythm: one notice per turn; no new check while one is still open
 * @user-story US-002 (AC-002.2..AC-002.4, as amended for appended delivery)
 */
import { expect, test } from 'claude-code/testing'
import { answered, fakeEngine, MINUTE, NOW, runTurn, settle } from './test-engine'

test('should not fork again in a turn after a report', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests were never run.'))
  await runTurn($, 'turn-1', 19)
  expect(world.forks.length).toBe(1)
  expect(world.appended.length).toBe(1)
})

test('should fork again in a later turn after a report', async ($, on) => {
  let n = 0
  const world = fakeEngine(on, undefined, () => answered(`Finding number ${++n}.`))
  await runTurn($, 'turn-1', 7)
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(2)
  expect(world.appended.length).toBe(2)
})

test('should not fork while the last check is still running', async ($, on) => {
  const world = fakeEngine(on, undefined, () => new Promise(() => {}))
  await runTurn($, 'turn-1', 13)
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(1)
})

/**
 * @behavior A check that never comes back does not switch heads-ups off for the rest of the session
 * @business-rule A check blocks new ones only while it started less than 5 minutes ago
 */
test('should still not fork while the last check started under 5 minutes ago', async ($, on) => {
  const world = fakeEngine(on, undefined, () => new Promise(() => {}))
  await runTurn($, 'turn-1', 7)
  world.now = NOW + 4 * MINUTE
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(1)
})

test('should fork again once the last check has been stuck for over 5 minutes', async ($, on) => {
  const world = fakeEngine(on, undefined, () => new Promise(() => {}))
  await runTurn($, 'turn-1', 7)
  world.now = NOW + 5 * MINUTE + 1
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(2)
})

test('should keep a newer check running when a stuck one finishes late', async ($, on) => {
  let finishFirst: (reply: ReturnType<typeof answered>) => void = () => {}
  const replies = [new Promise<ReturnType<typeof answered>>(resolve => { finishFirst = resolve }), new Promise<never>(() => {})]
  const world = fakeEngine(on, undefined, () => replies[world.forks.length - 1])
  await runTurn($, 'turn-1', 7)
  world.now = NOW + 5 * MINUTE + 1
  await runTurn($, 'turn-2', 7)
  finishFirst(answered('NOTHING'))
  await settle()
  await runTurn($, 'turn-3', 7)
  expect(world.forks.length).toBe(2)
})
