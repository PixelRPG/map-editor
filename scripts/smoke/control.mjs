/** Talks to a running maker over `org.pixelrpg.maker.Control`, for the checks that drive it. */
import { spawn } from 'node:child_process'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Run a command, resolving to `{ code, stdout }` and never rejecting. */
function run(cmd, argv, timeoutMs = 30_000) {
  return new Promise((resolve) => {
    const child = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs)
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout })
    })
    child.on('error', () => {
      clearTimeout(timer)
      resolve({ code: 1, stdout: '' })
    })
  })
}

export const control = (label, method, ...rest) =>
  run('gdbus', [
    'call',
    '--session',
    '--dest',
    `org.pixelrpg.maker.${label}`,
    '--object-path',
    `/org/pixelrpg/maker/${label}/control`,
    '--method',
    `org.pixelrpg.maker.Control.${method}`,
    ...rest,
  ])

/** Whether the app is through with starting: GTK exports this object for it, whatever the app does. */
export const isUp = async (label) => {
  const path = `/org/pixelrpg/maker/${label}`
  const to = ['--dest', `org.pixelrpg.maker.${label}`, '--object-path', path]
  return (await run('gdbus', ['call', '--session', ...to, '--method', 'org.gtk.Actions.List'])).code === 0
}

/**
 * Parse `gdbus`'s GVariant reply into the status object.
 *
 * gdbus prints the payload single-quoted, and switches to DOUBLE quotes
 * with backslash-escaped inner quotes as soon as it contains an
 * apostrophe — `games/harvest` has "Granny's kitchen", so both forms
 * show up in one session. Grepping the raw text therefore silently stops
 * matching halfway through a run; unwrap it properly instead.
 */
function parseStatus(stdout) {
  const text = stdout.trim()
  if (!text.startsWith('(')) return null
  const inner = text.slice(1, text.lastIndexOf(',)') >= 0 ? text.lastIndexOf(',)') : text.length - 1).trim()
  const quote = inner[0]
  if (quote !== "'" && quote !== '"') return null
  const body = inner.slice(1, -1)
  const json = quote === '"' ? body.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : body
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

export async function status(label) {
  const { code, stdout } = await control(label, 'GetStatus')
  return code === 0 ? parseStatus(stdout) : null
}

/**
 * Activate `win.open-scene-by-id`.
 *
 * The value needs TWO layers of quoting: gdbus GVariant-unquotes each
 * argument before the app sees it, and the app then `JSON.parse`s what is
 * left. A single layer arrives as a bare word, `JSON.parse` throws inside
 * the D-Bus handler, and the action silently never runs — which looks
 * exactly like "the map failed to open".
 */
export const openScene = (label, map) => control(label, 'ActivateAction', 'win', 'open-scene-by-id', `"\\"${map}\\""`)

export async function waitFor(label, predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let last = null
  while (Date.now() < deadline) {
    last = await status(label)
    if (last && predicate(last)) return last
    await sleep(150)
  }
  return last
}
