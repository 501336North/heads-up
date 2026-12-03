import type { EngineInterface } from 'claude-code'

// The relay's rotation: past 1 MB the log is renamed to .1 (one kept) and a new one started (ADR-012).
const LOG_NAME = 'reviewer.log'
const LOG_ROTATE_BYTES = 1024 * 1024

/** Appends `entry` (one or more lines) to <dir>/reviewer.log, rotating it first when it is past 1 MB. Best effort. */
export async function logEntry($: EngineInterface, dir: string, entry: string): Promise<void> {
  const path = `${dir}/${LOG_NAME}`
  try {
    let current = ''
    if (await $.fs.exists(path)) {
      const stat = await $.fs.stat(path)
      if (stat.kind !== 'file' || stat.isLink) return
      if (stat.size > LOG_ROTATE_BYTES) await $.fs.rename(path, `${path}.1`)
      else current = String(await $.fs.read(path))
    }
    await $.fs.write(path, `${current}${entry}\n`)
  } catch {
    // The log is a convenience: a log that cannot be written never disturbs the session.
  }
}
