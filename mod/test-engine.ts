/**
 * Test support: stands in for the engine beneath the heads-up module (env, session id, clock, files, the model
 * fork, session rows) and runs main-agent turns step by step. Not loaded by the plugin.
 */
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

export type ForkUsage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

export type ForkReply =
  | { isAnswered: true; text: string; usage: ForkUsage }
  | { isAnswered: false; reason: string }

export type World = {
  env: Record<string, string | undefined>
  forks: { prompt: string; effort?: unknown }[]
  appended: string[]
  files: Map<string, string>
  /** Every path written, in order. */
  writes: string[]
  mtimes: Map<string, number>
  /** Paths that are symbolic links. A path with files beneath it is a directory. */
  links: Set<string>
  sessionId: string
  /** What the clock reads; NOW unless a test moves it. */
  now: number
  isReadOnly?: boolean
  isAppendRefused?: boolean
  fork: () => ForkReply | Promise<ForkReply>
}

export const NOW = 1_796_313_600_000
export const MINUTE = 60 * 1000
export const DAY = 24 * 60 * MINUTE

export const T3_ENV = { CLAUDE_CODE_ENTRYPOINT: 't3-code', HOME: '/home/test' }

export function answered(text: string, usage: ForkUsage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 700, cache_creation_input_tokens: 3 }): ForkReply {
  return { isAnswered: true, text, usage }
}

export function fakeEngine(on: On, env: Record<string, string | undefined> = T3_ENV, fork: World['fork'] = () => answered('NOTHING')): World {
  const world: World = { env, forks: [], appended: [], files: new Map(), writes: [], mtimes: new Map(), links: new Set(), sessionId: 'session-1', now: NOW, fork }

  on('env.get', (_$, e) => ({ value: world.env[e.name] }))
  on('session.id', () => ({ value: world.sessionId }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: world.now }))
  on('fs.list', (_$, e) => {
    const prefix = `${e.path}/`
    const names = [...world.files.keys()].filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length))
    return { value: names.map(name => ({ name, kind: 'file' })) as never }
  })
  on('fs.stat', (_$, e) => {
    const isDir = !world.files.has(e.path) && [...world.files.keys()].some(path => path.startsWith(`${e.path}/`))
    // As the engine's: a missing path rejects with ENOENT.
    if (!isDir && !world.files.has(e.path) && !world.links.has(e.path)) return { deny: `stat ${e.path} failed: ENOENT` } as never
    const kind = isDir ? 'dir' : 'file'
    return { value: { kind, size: world.files.get(e.path)?.length ?? 0, mtimeMs: world.mtimes.get(e.path) ?? NOW, isLink: world.links.has(e.path) } as never }
  })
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
  // As the engine's: true for a file, a folder or a link.
  on('fs.exists', (_$, e) => ({
    value: world.files.has(e.path) || world.links.has(e.path) || [...world.files.keys()].some(path => path.startsWith(`${e.path}/`)),
  }))
  on('fs.read', (_$, e) => {
    const text = world.files.get(e.path)
    if (text === undefined) throw Object.assign(new Error(`ENOENT: ${e.path}`), { code: 'ENOENT' })
    return { value: text }
  })
  on('fs.write', (_$, e) => {
    world.writes.push(e.path)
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
    // A plugin above refusing the append: the call resolves with its reason and nothing is stored.
    if (world.isAppendRefused) return { deny: 'append refused' } as never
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

/** The tag on the notice markers of a delivered heads-up, '' when it has none. */
export function noticeTag(text: string): string {
  return /^--- notice ([0-9a-f]+) ---$/m.exec(text)?.[1] ?? ''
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
