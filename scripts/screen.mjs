/**
 * The screen a test runs on: one of its own that nobody sees. A window on the
 * desktop of whoever works there takes their focus, and a covered one gets no
 * picture, so its test says nothing. That is why nobody gets there by leaving
 * something out: it takes `--on-my-desktop`.
 */
import { existsSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The word that lets the windows of a test open on the desktop that is there. */
export const ON_DESKTOP = 'on-my-desktop'

const OWN = join(dirname(fileURLToPath(import.meta.url)), 'with-display.sh')

const isInstalled = (program) =>
  (process.env.PATH ?? '').split(delimiter).some((folder) => existsSync(join(folder, program)))

/**
 * The command in `PIXELRPG_DISPLAY`, as a shell reads it: `headless-run --size
 * 1920x1200 --`. A path is taken as it is. `null` when none is set.
 */
function askedScreen() {
  const asked = process.env.PIXELRPG_DISPLAY?.trim()
  if (!asked) return null
  return existsSync(asked) ? [resolve(asked)] : ['sh', '-c', `exec ${asked} "$@"`, 'sh']
}

/**
 * How to get a screen for each process: the command to put before another, and its
 * environment. Only a map in a window needs GL (`with-display.sh`). Where there is no
 * screen to be had, this ends the script and says what to do. Ask before anything is built.
 */
export function screens(isOnDesktop = false) {
  if (isOnDesktop) return () => ({ command: [], env: {} })
  // In CI a missing labwc is a fault of the image, and `with-display.sh` says so.
  const command = askedScreen() ?? (process.env.CI || isInstalled('labwc') ? [OWN] : null)
  if (!command) {
    console.error(
      `No screen for the windows of this test: install labwc and wlr-randr, or set PIXELRPG_DISPLAY to a command that runs another on a headless screen (--${ON_DESKTOP} opens them on yours).`,
    )
    process.exit(2)
  }
  return (withGl) => ({ command, env: withGl ? { PIXELRPG_DISPLAY_GL: '1' } : {} })
}
