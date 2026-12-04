/**
 * @behavior A check that goes wrong never disturbs the session, and every check leaves a line in the reviewer log
 * @business-rule Failures are silent to the person and the agent, but logged; the log is rotated like the relay's
 * @user-story US-004 (AC-004.1..AC-004.3), US-005 (AC-005.1, AC-005.2)
 */
import { expect, test } from 'claude-code/testing'
import { answered, DAY, fakeEngine, NOW, runTurn, noticeTag } from './test-engine'
import { frame } from './frame'

const LOG = '/home/test/.claude/heads-up/reviewer.log'

test('should check again in a later turn after a fork that rejected', async ($, on) => {
  let calls = 0
  const world = fakeEngine(on, undefined, () => (++calls === 1 ? Promise.reject(new Error('overloaded')) : answered('NOTHING')))
  await runTurn($, 'turn-1', 7)
  await runTurn($, 'turn-2', 7)
  expect(world.forks.length).toBe(2)
  expect(world.appended.length).toBe(0)
})

test('should log a heads-up whose append was refused as not delivered, and carry on', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests were never run.'))
  world.isAppendRefused = true
  await runTurn($, 'turn-1', 7)
  expect(world.forks.length).toBe(1)
  expect(world.files.get(LOG)).toContain('turn-1 step 6 · not delivered · in 10 out 5')
})

test('should deliver a finding at a later check when its first append was refused', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests were never run.'))
  world.isAppendRefused = true
  await runTurn($, 'turn-1', 7)
  world.isAppendRefused = false
  await runTurn($, 'turn-2', 7)
  expect(world.appended).toEqual([frame('The tests were never run.', noticeTag(world.appended[0]))])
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
  expect(lines[0]).toContain('in 10 out 5 cache read 700 write 3')
})

test('should log a finding with its quoted line', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('The tests\nwere never run.'))
  await runTurn($, 'turn-1', 7)
  expect(world.files.get(LOG)).toContain('reported · in 10 out 5 cache read 700 write 3\n  > The tests were never run.')
})

test('should log cache usage as 0 when the fork reports none', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING', { input_tokens: 10, output_tokens: 5 }))
  await runTurn($, 'turn-1', 7)
  expect(world.files.get(LOG)).toContain('nothing · in 10 out 5 cache read 0 write 0')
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

/**
 * @behavior The reviewer log is never written through a link to somewhere else, nor into something that is not a folder
 * @business-rule The log is written (and rotated) only inside a state folder that is a real directory
 */
const STATE = '/home/test/.claude/heads-up'

test('should not write the log when the state folder is a symbolic link', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))
  world.links.add(STATE)
  await runTurn($, 'turn-1', 7)
  expect(world.files.has(LOG)).toBe(false)
})

test('should not write or rotate the log when the state folder is not a directory', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))
  world.files.set(STATE, '')
  world.files.set(LOG, 'x'.repeat(1024 * 1024 + 1))
  await runTurn($, 'turn-1', 7)
  expect(world.files.has(`${LOG}.1`)).toBe(false)
  expect(world.files.get(LOG)?.length).toBe(1024 * 1024 + 1)
})

/**
 * @behavior The reviewer log keeps findings in full, but only for the last 30 days
 * @business-rule Each time the log is written, entries older than 30 days (a dated line and its quoted lines) are
 * dropped; lines that carry no date are kept
 */
test('should drop log entries older than 30 days, with their quoted lines, and keep newer and undated lines', async ($, on) => {
  const world = fakeEngine(on, undefined, () => answered('NOTHING'))
  const old = new Date(NOW - 31 * DAY).toISOString()
  const recent = new Date(NOW - 29 * DAY).toISOString()
  world.files.set(LOG, `${old} · session old-1 · reported\n  > old finding\n${recent} · session recent-1 · nothing\nundated note\n`)
  await runTurn($, 'turn-1', 7)
  const log = world.files.get(LOG) ?? ''
  expect(log).not.toContain('old-1')
  expect(log).not.toContain('old finding')
  expect(log).toContain(`${recent} · session recent-1 · nothing\nundated note\n`)
  expect(log).toContain('turn-1 step 6 · nothing')
})
