/**
 * @behavior With heads-up installed twice (on its own and inside OSS), each step is checked once, not twice
 * @business-rule The first copy to claim a step checks it; the state folder follows the relay's rule
 * @user-story US-006 (AC-006.3)
 */
import { expect, test } from 'claude-code/testing'
import { fakeEngine, runTurn, T3_ENV } from './test-engine'

test('should not fork when the other copy already claimed the step', async ($, on) => {
  const world = fakeEngine(on)
  world.files.set('/home/test/.claude/heads-up/reviewer/session-1-turn-1-6', '')
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(0)
})

test('should claim the step under HEADS_UP_STATE_DIR when it is set', async ($, on) => {
  const world = fakeEngine(on, { ...T3_ENV, HEADS_UP_STATE_DIR: '/state' })
  await runTurn($, 'turn-1', 7)
  expect(world.files.has('/state/reviewer/session-1-turn-1-6')).toBe(true)
  expect(world.forks.length).toBe(1)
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
