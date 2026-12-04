import type { EngineInterface } from 'claude-code'

// The relay's rotation: past 1 MB the log is renamed to .1 (one kept) and a new one started (ADR-012).
const LOG_NAME = 'reviewer.log'
const LOG_ROTATE_BYTES = 1024 * 1024
// Owner pick: findings are logged in full and kept for this long.
const LOG_DAYS = 30
// A log entry's first line starts with its ISO time; its quoted lines follow, each starting with this.
const DATED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/
const QUOTED = '  > '

/** `log` without the entries dated before `cutoff`; lines that carry no date are kept. */
function withoutOld(log: string, cutoff: number): string {
  let isOld = false
  return log
    .split('\n')
    .filter(line => {
      const time = DATED.exec(line)?.[0]
      if (time !== undefined) isOld = Date.parse(time) < cutoff
      else if (!line.startsWith(QUOTED)) isOld = false
      return !isOld
    })
    .join('\n')
}

/** The time before which a log entry is too old to keep. */
async function logCutoff($: EngineInterface): Promise<number> {
  return (await $.clock.now()) - LOG_DAYS * 24 * 60 * 60 * 1000
}

/**
 * Appends `entry` (one or more lines) to <dir>/reviewer.log, rotating it first when it is past 1 MB and dropping
 * entries older than LOG_DAYS. Only when <dir> is
 * a real directory, never a link. Best effort.
 */
export async function logEntry($: EngineInterface, dir: string, entry: string): Promise<void> {
  const path = `${dir}/${LOG_NAME}`
  try {
    const folder = await $.fs.stat(dir)
    if (folder.kind !== 'dir' || folder.isLink) return
    let current = ''
    if (await $.fs.exists(path)) {
      const stat = await $.fs.stat(path)
      if (stat.kind !== 'file' || stat.isLink) return
      if (stat.size > LOG_ROTATE_BYTES) await $.fs.rename(path, `${path}.1`)
      else current = withoutOld(String(await $.fs.read(path)), await logCutoff($))
    }
    await $.fs.write(path, `${current}${entry}\n`)
  } catch {
    // The log is a convenience: a log that cannot be written never disturbs the session.
  }
}

/** Drops entries older than LOG_DAYS from reviewer.log and reviewer.log.1 in `dir`, each only when a regular file. */
export async function dropOldEntries($: EngineInterface, dir: string): Promise<void> {
  const cutoff = await logCutoff($)
  for (const path of [`${dir}/${LOG_NAME}`, `${dir}/${LOG_NAME}.1`]) {
    try {
      const stat = await $.fs.stat(path)
      if (stat.kind !== 'file' || stat.isLink) continue
      const text = String(await $.fs.read(path))
      const kept = withoutOld(text, cutoff)
      if (kept !== text) await $.fs.write(path, kept)
    } catch {
      // Missing or unreadable: left for the next session.
    }
  }
}
