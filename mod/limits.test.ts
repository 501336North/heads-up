/**
 * @behavior A long turn gets at most one heads-up, and checks never pile up on each other
 * @business-rule Claude Code's own rhythm: one notice per turn; no new check while one is still open
 * @user-story US-002 (AC-002.2..AC-002.4, as amended for appended delivery)
 */
import { expect, test } from 'claude-code/testing'
import { answered, fakeEngine, runTurn } from './test-engine'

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
