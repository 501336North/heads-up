/**
 * Acceptance: heads-ups in T3 Code (heads-up-reviewer).
 *
 * The boundary is the engine: the test raises the main agent's model steps and stands in for the engine beneath the
 * plugin (env, files, the model fork, session rows).
 *
 * @behavior In a T3 session, a long turn with a problem gets a heads-up the agent passes on, without the person asking
 * @user-story US-001 Heads-ups in T3; US-002 same rhythm as Claude Code's own; US-003 only where heads-ups are missing
 */
import { expect, test } from 'claude-code/testing'
import { answered, fakeEngine, noticeTag, runTurn } from './test-engine'

const FINDING = 'The agent committed the fix but never pushed it, so it exists only on this laptop.'

test('AC-001.1: in T3, a 7-step turn with a finding gets one heads-up for the agent', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered(FINDING))

  await runTurn($, 'turn-1', 7)

  expect(world.forks.length).toBe(1)
  expect(world.forks[0].effort).toBeUndefined()
  expect(world.appended.length).toBe(1)
  const tag = noticeTag(world.appended[0])
  expect(tag.length).toBeGreaterThanOrEqual(6)
  expect(world.appended[0]).toContain(`--- notice ${tag} ---`)
  expect(world.appended[0]).toContain(`--- end notice ${tag} ---`)
  expect(world.appended[0]).toContain(`> ${FINDING}`)
  expect(world.appended[0]).toContain('unverified claim')
})

test('AC-001.2: in T3, a check that finds nothing says nothing', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))

  await runTurn($, 'turn-1', 7)

  expect(world.forks.length).toBe(1)
  expect(world.appended.length).toBe(0)
})

test('AC-002.1: a turn of fewer than 7 steps is never checked', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered(FINDING))

  await runTurn($, 'turn-1', 6)

  expect(world.forks.length).toBe(0)
})

test('AC-003.1: a terminal session is never checked', async ($, on) => {
  const world = fakeEngine(on, { CLAUDE_CODE_ENTRYPOINT: 'cli', HOME: '/home/test' }, () => answered(FINDING))

  await runTurn($, 'turn-1', 13)

  expect(world.forks.length).toBe(0)
  expect(world.appended.length).toBe(0)
})
