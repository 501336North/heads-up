/**
 * @behavior In T3, the heads-up check looks at a long turn every 6th model step and never slows the step down
 * @business-rule Same rhythm as Claude Code's own heads-ups: steps 6, 12, 18 of the main agent's turn
 * @user-story US-002 (AC-002.1)
 */
import { expect, test } from 'claude-code/testing'
import { fakeEngine, runTurn } from './test-engine'

test('should fork at steps 6, 12 and 18 of a turn with no finding', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 19)
  expect(world.forks.length).toBe(3)
})

test('should not fork at steps 0 to 5', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 6)
  expect(world.forks.length).toBe(0)
})

test('should fork with effort low and the reviewer question', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7)
  expect(world.forks[0].effort).toBe('low')
  expect(world.forks[0].prompt).toContain('NOTHING')
})

test('should not delay the step while the fork is pending', async ($, on) => {
  const world = fakeEngine(on, undefined, () => new Promise(() => {}))
  const results = await runTurn($, 'turn-1', 8)
  expect(results.length).toBe(8)
  expect(world.forks.length).toBe(1)
})
