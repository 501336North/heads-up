/**
 * Test support: stands in for the engine beneath the heads-up module (env, session id, clock, files, the model
 * fork, session rows) and runs main-agent turns step by step. Not loaded by the plugin.
 */
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

export type ForkReply =
  | { isAnswered: true; text: string; usage: { input_tokens: number; output_tokens: number } }
  | { isAnswered: false; reason: string }

export type World = {
  env: Record<string, string | undefined>
  forks: { prompt: string; effort?: unknown }[]
  appended: string[]
  files: Map<string, string>
  mtimes: Map<string, number>
  isReadOnly?: boolean
  isAppendRefused?: boolean
  fork: () => ForkReply | Promise<ForkReply>
}

export const NOW = 1_796_313_600_000
export const DAY = 24 * 60 * 60 * 1000

export const T3_ENV = { CLAUDE_CODE_ENTRYPOINT: 't3-code', HOME: '/home/test' }

export function answered(text: string): ForkReply {
  return { isAnswered: true, text, usage: { input_tokens: 10, output_tokens: 5 } }
}

export function fakeEngine(on: On, env: Record<string, string | undefined> = T3_ENV, fork: World['fork'] = () => answered('NOTHING')): World {
  const world: World = { env, forks: [], appended: [], files: new Map(), mtimes: new Map(), fork }

  on('env.get', (_$, e) => ({ value: world.env[e.name] }))
  on('session.id', () => ({ value: 'session-1' }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: NOW }))
  on('fs.list', (_$, e) => {
    const prefix = `${e.path}/`
    const names = [...world.files.keys()].filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length))
    return { value: names.map(name => ({ name, kind: 'file' })) as never }
  })
  on('fs.stat', (_$, e) => ({ value: { kind: 'file', size: world.files.get(e.path)?.length ?? 0, mtimeMs: world.mtimes.get(e.path) ?? NOW, isLink: false } as never }))
  on('fs.remove', (_$, e) => {
    world.files.delete(e.path)
    return { value: undefined }
  })
  on('fs.rename', (_$, e) => {
    const text = world.files.get(e.from)
    if (text === undefined) throw Object.assign(new Error(`ENOENT: ${e.from}`), { code: 'ENOENT' })
    world.files.set(e.to, text)
    world.files.delete(e.from)
    return { value: undefined }
  })
  on('fs.exists', (_$, e) => ({ value: world.files.has(e.path) }))
  on('fs.read', (_$, e) => {
    const text = world.files.get(e.path)
    if (text === undefined) throw Object.assign(new Error(`ENOENT: ${e.path}`), { code: 'ENOENT' })
    return { value: text }
  })
  on('fs.write', (_$, e) => {
    if (world.isReadOnly) throw Object.assign(new Error(`EACCES: ${e.path}`), { code: 'EACCES' })
    if (e.ifVersion === 0) {
      if (world.files.has(e.path)) return { value: { isSet: false, version: 1 } }
      world.files.set(e.path, e.text)
      return { value: { isSet: true, version: 1 } }
    }
    world.files.set(e.path, e.text)
    return { value: undefined }
  })
  on('model.fork', async (_$, e) => {
    world.forks.push({ prompt: e.prompt, effort: e.effort })
    return { value: (await world.fork()) as never }
  })
  on('session.append', (_$, e, next) => {
    if (world.isAppendRefused) throw new Error('append refused')
    const content = (e as unknown as { message: { content: { text: string }[] } }).message.content
    world.appended.push(content.map(block => block.text).join(''))
    return next(e)
  })
  on('turn.step', async function* (_$, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'tool_use',
      usage: null,
      id: `msg-${e.turnId}-${e.index}`,
    } as never
  })
  return world
}

/** Runs one turn of `steps` model steps (indexes 0..steps-1), reading each step's stream to its end. */
export async function runTurn($: Engine, turnId: string, steps: number, agentId?: string): Promise<unknown[]> {
  const results: unknown[] = []
  for (let index = 0; index < steps; index++) {
    const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', messageCount: index * 2 + 1, ...(agentId ? { agentId } : {}) })
    let step = await stream.next()
    while (!step.done) step = await stream.next()
    results.push(step.value)
  }
  await settle()
  return results
}

/** Lets fire-and-forget work (the fork, then the delivery) finish. */
export function settle(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 30))
}
