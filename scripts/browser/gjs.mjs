/** A device that is no browser: the line of the maker's world, in a GJS process (`line-peer.mjs`), or the game in a window (`look-on-window.mjs`). */
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { privateEnv } from '../private-home.mjs'
import { wait } from './wire.mjs'

const MODULES = join(dirname(fileURLToPath(import.meta.url)), '../../node_modules/@gjsify')
const ANSWER_MS = 30_000

/** Where the native parts are, which `gjsify run` would say. */
export function natives() {
  const folder = `linux-${process.arch}`
  const paths = readdirSync(MODULES)
    .filter((name) => name.endsWith(`-${folder}`))
    .map((name) => join(MODULES, name, 'prebuilds', folder))
    .join(':')
  return { GI_TYPELIB_PATH: paths, LD_LIBRARY_PATH: paths }
}

/**
 * `bundle`: one of them, bundled. `env`: what is different for this one. `through`: a program that starts it, with its
 * words. `hear` gets every line it says beside its answers.
 */
export async function openGjs(bundle, env = {}, { through = [], hear = () => {} } = {}) {
  const [program, ...words] = [...through, 'gjs', '-m', bundle]
  const child = spawn(program, words, {
    env: { ...privateEnv(process.env), ...natives(), ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const gone = new Promise((done) => child.once('close', done))
  const waiting = new Map()
  let said = ''
  let last = 0
  let isGone = false
  const ended = (error) => {
    isGone = true
    for (const { failed } of waiting.values()) failed(error)
    waiting.clear()
  }
  child.once('error', ended)
  child.once('close', () => ended(new Error(`gjs ended:\n${said}`)))
  child.stdin.on('error', () => {})
  child.stderr.setEncoding('utf8').on('data', (chunk) => (said = (said + chunk).slice(-4000)))
  createInterface({ input: child.stderr }).on('line', hear)
  createInterface({ input: child.stdout }).on('line', (text) => {
    if (!text.startsWith('ANSWER ')) return hear(text)
    const { id, value, error } = JSON.parse(text.slice('ANSWER '.length))
    const asked = waiting.get(id)
    waiting.delete(id)
    if (error) asked?.failed(new Error(error))
    else asked?.done(value)
  })
  const answerTo = (id) =>
    new Promise((done, failed) => {
      const timer = setTimeout(() => failed(new Error(`gjs: no answer after ${ANSWER_MS} ms\n${said}`)), ANSWER_MS)
      const settle = (end) => (value) => {
        clearTimeout(timer)
        end(value)
      }
      waiting.set(id, { done: settle(done), failed: settle(failed) })
    })
  await answerTo(0)
  return {
    name: 'GJS',
    pid: child.pid,
    errors: [],
    get hasEnded() {
      return isGone
    },
    evaluate(expression) {
      if (isGone) throw new Error(`gjs has ended:\n${said}`)
      const id = ++last
      child.stdin.write(`${JSON.stringify({ id, expression })}\n`)
      return answerTo(id)
    },
    async close() {
      child.stdin.end()
      await Promise.race([gone, wait(2000).then(() => child.kill('SIGKILL'))])
    },
  }
}
