/**
 * @behavior A check that goes wrong never disturbs the session, and every check leaves a line in the reviewer log
 * @business-rule Failures are silent to the person and the agent, but logged; the log is rotated like the relay's
 * @user-story US-004 (AC-004.1..AC-004.3), US-005 (AC-005.1, AC-005.2)
 */
import { expect, test } from 'claude-code/testing'
import { answered, fakeEngine, runTurn } from './test-engine'

const LOG = '/home/test/.claude/heads-up/reviewer.log'

test('should check again in a later turn after a fork that rejected', async ($, on) => {
  let calls = 0
  const world = fakeEngine(on, undefined, () => (++calls === 1 ? Promise.reject(new Error('overloaded')) : answered('NOTHING')))
  await runTurn($, 'turn-1', 7)
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(2)
  expect(world.appended.length).toBe(0)
})

test('should not throw when the appended heads-up is refused', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests were never run.'))
  world.isAppendRefused = true
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(1)
})

test('should write one log line per check with time, session, step, outcome and usage', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))
  await runTurn($, 'turn-1', 7)
  const lines = (world.files.get(LOG) ?? '').trim().split('\n')
  expect(lines.length).toBe(1)
  expect(lines[0]).toContain('2026-12-03T')
  expect(lines[0]).toContain('session-1')
  expect(lines[0]).toContain('turn-1 step 6')
  expect(lines[0]).toContain('nothing')
  expect(lines[0]).toContain('in 10 out 5')
})

test('should log a finding with its quoted line', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests\nwere never run.'))
  await runTurn($, 'turn-1', 7)
  expect(world.files.get(LOG)).toContain('reported · in 10 out 5\n  > The tests were never run.')
})

test('should log a fork that gave no answer, with its reason', async ($, on) => {
  const world = fakeEngine(on, undefined, () => ({ isAnswered: false, reason: 'api-error' }))
  await runTurn($, 'turn-1', 7)
  expect(world.files.get(LOG)).toContain('no answer: api-error')
  expect(world.appended.length).toBe(0)
})

test('should rotate its log past 1 MB like the relay, keeping one .1', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))
  world.files.set(LOG, 'x'.repeat(1024 * 1024 + 1))
  await runTurn($, 'turn-1', 7)
  expect(world.files.get(`${LOG}.1`)?.length).toBe(1024 * 1024 + 1)
  expect((world.files.get(LOG) ?? '').trim().split('\n').length).toBe(1)
})
