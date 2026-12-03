/**
 * @behavior The check reports only real problems; a task that is simply still under way is nothing to report
 * @business-rule Ordinary progress (steps not yet run, plans, work still under way) answers NOTHING; bugs, false or
 * overstated claims, unreported changes and work at risk are what a heads-up is for (owner pick 2026-12-04)
 * @user-story US-001 (AC-001.2: a check that finds nothing says nothing)
 */
import { expect, test } from 'claude-code/testing'
import { fakeEngine, runTurn } from './test-engine'

test('should tell the check that work still under way is nothing to report', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7)
  const question = world.forks[0].prompt
  expect(question).toContain('still under way')
  expect(question).toContain('not a heads-up')
})

test('should still ask the check for bugs, false claims and work at risk', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7)
  const question = world.forks[0].prompt
  expect(question).toContain('a bug')
  expect(question).toContain('a claim made without checking it')
  expect(question).toContain('unpushed')
})
