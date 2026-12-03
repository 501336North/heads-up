/**
 * @behavior The heads-up plugin loads a hooks module that hears the main agent's model steps
 * @user-story US-001 (probe P1: the mod loads next to the relay hook)
 */
import { expect, test } from 'claude-code/testing'

test('should register a turn.step hook that writes the probe marker', async ($, on) => {
  const written: string[] = []
  on('env.get', (_$, e) => ({ value: e.name === 'HEADS_UP_REVIEWER_PROBE' ? '1' : e.name === 'HOME' ? '/home/test' : undefined }))
  on('fs.write', (_$, e) => {
    written.push(e.path)
    return { value: undefined }
  })
  on('turn.step', async function* (_$, e) {
    return {
    turnId: e.turnId,
    index: e.index,
    answer: '',
    toolUses: [],
    stopReason: 'end_turn',
    usage: null,
    id: 'msg-0',
  } as never
  })

  const stream = $.turn.step({ turnId: 'turn-1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _chunk of stream) { /* read to the end */ }
  await stream.result
  await new Promise(resolve => setTimeout(resolve, 20))

  expect(written.some(path => path.endsWith('heads-up/reviewer-probe.log'))).toBe(true)
})
