/**
 * @behavior The person is never told the same thing twice in one session
 * @business-rule A finding already reported in this session is not reported again (compared as the quoted line)
 * @user-story US-002 (AC-002.5)
 */
import { expect, test } from 'claude-code/testing'
import { answered, fakeEngine, runTurn } from './test-engine'

test('should not report a finding already reported in this session', async ($, on) => {
  const answers = ['The fix was never pushed.', '  The fix was never\npushed. ']
  const world = fakeEngine(on, undefined, () => answered(answers.shift() ?? 'NOTHING'))
  await runTurn($, 'turn-1', 7)
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(2)
  expect(world.appended.length).toBe(1)
})
