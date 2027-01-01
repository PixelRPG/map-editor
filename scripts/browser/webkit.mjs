/**
 * WebKitGTK through WebDriver, in `webkit-window.js`. It needs a screen, which
 * the script that opens it has to get (`moveToScreen`), and `gjs`; `WEBKIT_DRIVER` names the
 * driver when it is not `WebKitWebDriver`.
 *
 * This is the engine of Safari, not Safari (`apps/game-browser/README.md`).
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYS } from './firefox.mjs'
import { wait } from './wire.mjs'

const WINDOW = fileURLToPath(new URL('webkit-window.js', import.meta.url))
const START_MS = 30_000
const ANSWER_MS = 20_000
const POLL_MS = 10

/** The driver does not tell the port it took, so it is given one. */
const freePort = () =>
  new Promise((done, failed) => {
    const server = createServer()
    server.once('error', failed).listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

/** A new home for the driver and the window: nothing of the person is read, nothing stays. */
function newHome() {
  const home = mkdtempSync(join(tmpdir(), 'pixelrpg-webkit-'))
  const folders = { HOME: home }
  for (const kind of ['DATA', 'CONFIG', 'CACHE', 'STATE']) {
    folders[`XDG_${kind}_HOME`] = join(home, kind.toLowerCase())
    mkdirSync(folders[`XDG_${kind}_HOME`])
  }
  return folders
}

async function startDriver(env) {
  const port = await freePort()
  const program = process.env.WEBKIT_DRIVER ?? 'WebKitWebDriver'
  const child = spawn(program, [`--port=${port}`], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  const gone = new Promise((done) => child.once('close', done))
  const errors = []
  /** What else it and the window said last, for when there is trouble. */
  let said = ''
  let rest = ''
  let trouble = null
  child.once('error', (error) => (trouble = error))
  child.once('close', () => (trouble ??= new Error(`${program} ended:\n${said}`)))
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    said = (said + chunk).slice(-4000)
    const lines = (rest + chunk).split('\n')
    rest = lines.pop()
    for (const line of lines) if (line.startsWith('WRONG ')) errors.push(JSON.parse(line.slice('WRONG '.length)))
  })
  const call = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      signal: AbortSignal.timeout(ANSWER_MS),
      ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    }).catch((error) => {
      throw new Error(`No answer from ${program}: ${error.message}\n${said}`)
    })
    const { value } = await response.json()
    if (!response.ok) throw new Error(`${path.split('/').at(-1)}: ${value.error} ${value.message}`)
    return value
  }
  const end = Date.now() + START_MS
  while (!(await call('GET', '/status').catch(() => null))) {
    if (trouble || Date.now() > end) throw trouble ?? new Error(`${program} did not start`)
    await wait(50)
  }
  const stop = async () => {
    child.kill()
    await Promise.race([gone, wait(5000).then(() => child.kill('SIGKILL'))])
  }
  return { call, errors, stop, pid: child.pid }
}

/** Work an expression out on the page and leave the answer there under that number. */
const worksOut = (expression, number) => `const answers = (window.answers ??= {})
answers[${number}] = null
Promise.resolve().then(() => (${expression})).then(
  (value) => (answers[${number}] = { value }),
  (error) => (answers[${number}] = { error: String(error) }),
)`
/** The answer of that number, taken away; `null` before it is there, `undefined` on another page. */
const answerOf = (number) => `const { answers } = window
const answer = answers?.[${number}]
if (answer) delete answers[${number}]
return answer === undefined ? { error: 'The page has gone' } : answer`

/**
 * A finger the page makes itself. WebDriver's own arrives as a mouse here, and
 * nothing puts a real one on a hidden screen. The page's buttons outside of the
 * game get the click a browser would make of it.
 */
const touched = (type, x, y) => {
  const isDown = type === 'pointerdown'
  return `const at = ${isDown ? `(window.touchedAt = document.elementFromPoint(${x}, ${y}))` : 'window.touchedAt'}
const kind = { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }
at?.dispatchEvent(new PointerEvent('${type}', { ...kind, clientX: ${x}, clientY: ${y} }))
if ('${type}' === 'pointerup' && at && !(at instanceof HTMLCanvasElement)) at.click()`
}

export async function openWebKit(address, { width, height, touch = false, languages = 'en-US,en' }) {
  const home = newHome()
  const { call, errors, stop, pid } = await startDriver({ ...process.env, ...home })
  let session = null
  const close = async () => {
    if (session) await call('DELETE', session).catch(() => {})
    await stop()
    rmSync(home.HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const run = (script) => call('POST', `${session}/execute/sync`, { script, args: [] })
  /** The same for one that may lead away from the page: done it is, only its answer gets lost then. */
  const runAndGo = (script) =>
    run(script).catch((error) => {
      if (!error.message.includes('before the unload event')) throw error
      return true
    })
  /** Go to another page, and be there: what is asked before that would be answered by the old one. */
  const leaveFor = async (how) => {
    await runAndGo(`window.isOld = true; setTimeout(() => { ${how} })`)
    const end = Date.now() + ANSWER_MS
    while (await runAndGo('return window.isOld === true')) {
      if (Date.now() > end) throw new Error(`The page does not go away: ${how}`)
      await wait(POLL_MS)
    }
  }
  try {
    const args = ['-m', WINDOW, `${width}`, `${height}`, languages, touch ? 'touch' : 'mouse']
    const { sessionId } = await call('POST', '/session', {
      capabilities: {
        alwaysMatch: { pageLoadStrategy: 'none', 'webkitgtk:browserOptions': { binary: 'gjs', args } },
      },
    })
    session = `/session/${sessionId}`
    await leaveFor(`location.href = ${JSON.stringify(address)}`)
  } catch (error) {
    await close()
    throw error
  }

  let questions = 0
  /** Asked for again and again: while the driver waits for a script, no key gets through. */
  const evaluate = async (expression) => {
    const number = ++questions
    await run(worksOut(expression, number))
    const end = Date.now() + ANSWER_MS
    while (Date.now() < end) {
      const answer = await run(answerOf(number))
      if (answer?.error) throw new Error(answer.error)
      if (answer) return answer.value
      await wait(POLL_MS)
    }
    throw new Error(`No answer from the page after ${ANSWER_MS} ms`)
  }
  const act = (id, type, actions, parameters) =>
    call('POST', `${session}/actions`, { actions: [{ type, id, parameters, actions }] })
  const key = (type, code) => act('keys', 'key', [{ type, value: KEYS[code] ?? code.slice(-1).toLowerCase() }])
  const mouse = (...actions) => act('mouse', 'pointer', actions, { pointerType: 'mouse' })
  let at = [0, 0]
  const finger = (type, ...to) => {
    if (to.length) at = to
    return runAndGo(touched(type, ...at))
  }
  return {
    name: 'WebKit',
    pid,
    errors,
    close,
    evaluate,
    keyDown: (code) => key('keyDown', code),
    keyUp: (code) => key('keyUp', code),
    fingerDown: (x, y) => finger('pointerdown', x, y),
    fingerMove: (x, y) => finger('pointermove', x, y),
    fingerUp: () => finger('pointerup'),
    mouseDown: (x, y) =>
      mouse({ type: 'pointerMove', x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }),
    mouseUp: () => mouse({ type: 'pointerUp', button: 0 }),
    reload: () => leaveFor('location.reload()'),
    /** Leave the game for an empty page and come back: the window has one page, and its saves go with it. */
    async reopen() {
      const there = JSON.stringify(address)
      await leaveFor(`location.href = new URL('favicon.svg', ${there}).href`)
      // This is the same tab, and what a page keeps for a tab is not in another one.
      await leaveFor(`(sessionStorage.clear(), (location.href = ${there}))`)
    },
    shot: async () => Buffer.from(await call('GET', `${session}/screenshot`), 'base64'),
  }
}
