/** A browser with a remote end: a throwaway profile, a socket, numbered commands, events. */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const START_MS = 30_000
const ANSWER_MS = 20_000

export const wait = (ms) => new Promise((done) => setTimeout(done, ms))

/**
 * `browser` ends and its `profile` goes when this process does, however it
 * ends: a crash, a signal, even one that cannot be caught. A browser nobody
 * holds any more keeps drawing its game for hours. A shell waits for the end
 * of a pipe that only this process has open.
 */
export function endWithUs(browser, profile) {
  const script = `cat; kill "$0" && for _ in $(seq 50); do kill -0 "$0" || break; sleep 0.1; done; kill -9 "$0"; rm -rf "$1"`
  const watcher = spawn('sh', ['-c', script, String(browser.pid), profile], {
    // A group of its own: Ctrl+C would end it together with this process.
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  watcher.on('error', () => {})
  watcher.unref()
  watcher.stdin.unref()
  // Its number may belong to another program by then.
  browser.once('exit', () => watcher.kill())
}

/** Start `program` with a new profile; `address` finds the socket's URL in what it prints. `through`: a program that starts it, with its words. */
export async function startBrowser(program, name, argsFor, address, through = []) {
  const profile = mkdtempSync(join(tmpdir(), `pixelrpg-${name}-`))
  const [first, ...words] = [...through, program, ...argsFor(profile)]
  const child = spawn(first, words, { stdio: ['ignore', 'ignore', 'pipe'] })
  if (child.pid) endWithUs(child, profile)
  const gone = new Promise((done) => child.once('close', done))
  const close = async () => {
    child.kill()
    await Promise.race([gone, wait(5000).then(() => child.kill('SIGKILL'))])
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  let said = ''
  try {
    const url = await new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error(`${program} did not start:\n${said}`)), START_MS)
      child.once('error', failed)
      child.once('close', () => failed(new Error(`${program} ended at once:\n${said}`)))
      child.stderr.on('data', (chunk) => {
        said = (said + chunk).slice(-4000)
        const found = address.exec(said)
        if (!found) return
        clearTimeout(timer)
        done(found[1])
      })
    })
    return { url, close, pid: child.pid }
  } catch (error) {
    await close()
    throw error
  }
}

/** `send(method, params, extra)` answers with the result; `on(event)` hears everything without a number. */
export async function connect(url, on) {
  const socket = new WebSocket(url)
  const open = new Map()
  let last = 0
  await new Promise((done, failed) => {
    socket.onopen = done
    socket.onerror = () => failed(new Error(`No connection to ${url}`))
  })
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    const waiting = open.get(message.id)
    if (!waiting) return on(message)
    if (message.error)
      waiting.failed(new Error(`${waiting.method}: ${JSON.stringify(message.error)} ${message.message ?? ''}`))
    else waiting.done(message.result)
  }
  return (method, params = {}, extra = {}) =>
    new Promise((done, failed) => {
      const id = ++last
      const timer = setTimeout(() => settle(failed)(new Error(`${method}: no answer after ${ANSWER_MS} ms`)), ANSWER_MS)
      const settle = (end) => (value) => {
        clearTimeout(timer)
        open.delete(id)
        end(value)
      }
      open.set(id, { method, done: settle(done), failed: settle(failed) })
      socket.send(JSON.stringify({ id, method, params, ...extra }))
    })
}
