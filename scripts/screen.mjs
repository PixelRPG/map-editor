/** The screen a test runs on: one of its own that nobody sees, or the one that is there. */
import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const isInstalled = (program) =>
  (process.env.PATH ?? '').split(delimiter).some((folder) => existsSync(join(folder, program)))

/** Whether each process can have a screen of its own. */
export const hasScreens = Boolean(process.env.PIXELRPG_DISPLAY || process.env.CI || isInstalled('labwc'))

/** The command to put before another, and its environment. Only a map in a window needs GL (`with-display.sh`). */
export function screenFor(withGl) {
  if (!hasScreens) return { command: [], env: {} }
  const own = join(dirname(fileURLToPath(import.meta.url)), 'with-display.sh')
  return { command: [process.env.PIXELRPG_DISPLAY ?? own], env: withGl ? { PIXELRPG_DISPLAY_GL: '1' } : {} }
}
