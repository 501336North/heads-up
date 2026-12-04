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

/**
 * @behavior The check costs little: it reuses the conversation's cache and answers quickly
 * @business-rule A fork naming an effort can rewrite the whole conversation into a new cache entry, so the check names
 * none and asks for haste in its question instead (it has no tools and answers straight away)
 */
test('should fork with no effort named and the reviewer question', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7)
  expect(world.forks[0].effort).toBeUndefined()
  expect(world.forks[0].prompt).toContain('NOTHING')
})

test('should ask the check for haste: it has no tools and answers straight away', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7)
  expect(world.forks[0].prompt).toContain('no tools')
  expect(world.forks[0].prompt).toContain('straight away without thinking it over')
})

test('should not delay the step while the fork is pending', async ($, on) => {
  const world = fakeEngine(on, undefined, () => new Promise(() => {}))
  const results = await runTurn($, 'turn-1', 8)
  expect(results.length).toBe(8)
  expect(world.forks.length).toBe(1)
})
