/**
 * One run at a time in a folder of test bundles. A second one builds its bundle
 * over the one the first is starting its parts from, and clears away the logs
 * the first is about to read: that one ended with exit 1 and no test named.
 */
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/** The process that holds `lock`, or `null` when it is gone: a run that was killed leaves its lock behind. */
function holderOf(lock) {
  let pid = Number.NaN
  try {
    pid = Number(readFileSync(lock, 'utf8'))
    process.kill(pid, 0)
    return pid
  } catch (error) {
    // Alive, and somebody else's.
    return error.code === 'EPERM' ? pid : null
  }
}

/** Whether `lock` is ours now. It appears with the number in it: an empty one would look left behind. */
function take(lock) {
  const own = `${lock}.${process.pid}`
  writeFileSync(own, String(process.pid))
  try {
    linkSync(own, lock)
    return true
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    return false
  } finally {
    rmSync(own, { force: true })
  }
}

/**
 * Keeps `folders` for this process until it ends. Says so and ends with 1 when
 * another run is in one of them.
 */
export function claim(folders) {
  // The default action of a signal would skip the exit handler below.
  for (const [signal, code] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 }))
    process.once(signal, () => process.exit(code))
  for (const folder of folders) {
    mkdirSync(folder, { recursive: true })
    const lock = join(folder, 'run.lock')
    if (!take(lock)) {
      const holder = holderOf(lock)
      if (holder === null) rmSync(lock, { force: true })
      if (holder !== null || !take(lock)) {
        const where = relative('.', folder)
        console.error(`✗ Another test run (process ${holder ?? 'just started'}) is using ${where}.`)
        console.error('  Wait for it, or use a worktree of your own.')
        process.exit(1)
      }
    }
    process.on('exit', () => rmSync(lock, { force: true }))
  }
}
