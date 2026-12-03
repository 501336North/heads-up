/**
 * @behavior The check runs only in T3 Code, never when heads-up is switched off, and never for a subagent's steps
 * @business-rule Terminal, desktop and IDE sessions already get Claude Code's own heads-ups; HEADS_UP=off turns all of heads-up off
 * @user-story US-003 (AC-003.1..AC-003.3), US-002 (AC-002.6)
 */
import { expect, test } from 'claude-code/testing'
import { fakeEngine, runTurn, T3_ENV } from './test-engine'

for (const entrypoint of ['cli', 'claude-desktop', undefined]) {
  test(`should not fork when CLAUDE_CODE_ENTRYPOINT is ${entrypoint ?? 'unset'}`, async ($, on) => {
    const world = fakeEngine(on, { HOME: '/home/test', CLAUDE_CODE_ENTRYPOINT: entrypoint })
    await runTurn($, 'turn-1', 7)
    expect(world.forks.length).toBe(0)
  })
}

for (const off of ['off', 'OFF', ' off ']) {
  test(`should not fork when HEADS_UP is ${JSON.stringify(off)}`, async ($, on) => {
    const world = fakeEngine(on, { ...T3_ENV, HEADS_UP: off })
    await runTurn($, 'turn-1', 7)
    expect(world.forks.length).toBe(0)
  })
}

test('should not fork for a subagent step', async ($, on) => {
  const world = fakeEngine(on)
  await runTurn($, 'turn-1', 7, 'agent-1')
  expect(world.forks.length).toBe(0)
})

test('should pass every step through unchanged', async ($, on) => {
  fakeEngine(on)
  const results = await runTurn($, 'turn-1', 7)
  expect(results[6]).toEqual({ turnId: 'turn-1', index: 6, answer: '', toolUses: [], stopReason: 'tool_use', usage: null, id: 'msg-turn-1-6' })
})
