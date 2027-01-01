/**
 * The screen a test runs on: one of its own that nobody sees. A window on the
 * desktop of whoever works there takes their focus, and a covered one gets no
 * picture, so its test says nothing. That is why nobody gets there by leaving
 * something out: it takes `--on-my-desktop`.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The word that lets the windows of a test open on the desktop that is there. */
export const ON_DESKTOP = 'on-my-desktop'

/** Set for whatever runs on a screen that nobody sees, by `with-display.sh` too. */
const HAS_SCREEN = 'PIXELRPG_HAS_SCREEN'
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
      `No screen for the windows this opens: install labwc and wlr-randr, or set PIXELRPG_DISPLAY to a command that runs another on a headless screen (--${ON_DESKTOP} opens them on yours).`,
    )
    process.exit(2)
  }
  return (withGl) => ({ command, env: withGl ? { PIXELRPG_DISPLAY_GL: '1' } : {} })
}

/**
 * For a script that opens windows itself: runs it again on a screen that nobody
 * sees, and ends with it. Goes on where it is when it has one already, or on the
 * desktop when that is asked for. Call it before anything is opened or written.
 */
export async function moveToScreen(isOnDesktop = false) {
  if (isOnDesktop || process.env[HAS_SCREEN]) return
  const { command, env } = screens()(true)
  const again = [process.execPath, ...process.execArgv, ...process.argv.slice(1)]
  const [program, ...words] = [...command, 'env', `${HAS_SCREEN}=1`, ...again]
  const child = spawn(program, words, { stdio: 'inherit', env: { ...process.env, ...env } })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
  const status = await new Promise((done) => {
    child.once('error', (error) => {
      console.error(`no screen of our own: ${error.message}`)
      done(1)
    })
    child.once('close', (code) => done(code ?? 1))
  })
  process.exit(status)
}
