#!/usr/bin/env node
/**
 * Runs single specs: one, or a few of the same package.
 *
 *     node scripts/test-one.mjs packages/engine/src/systems/harvest.spec.ts
 *     node scripts/test-one.mjs drawing-tools            by its name, when only one is called so
 *     node scripts/test-one.mjs save-record node         under Node; what needs no screen runs under GJS else
 *     node scripts/test-one.mjs two-at-random --times 5  again and again, until one is red
 *     node scripts/test-one.mjs names --on-my-desktop    its windows open where you work, not on a screen of their own
 *
 * For `break-it.mjs`: `--globals tell` says which globals the bundle needs, and
 * with that list, `--globals a,b`, the next bundle is there in a third of the time.
 *
 * Only what the spec needs is bundled. It gets the time limits, the throwaway
 * home and the screen it has in the whole suite. Several runs side by side do
 * not disturb each other.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { commandsForBuiltFiles } from './built-files.mjs'
import { ON_DESKTOP, screens } from './screen.mjs'
import { findSpec, needsGl, needsScreen, writeEntry } from './specs.mjs'
import { RUN_LIMIT } from './test-parts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    times: { type: 'string', default: '1' },
    globals: { type: 'string' },
    [ON_DESKTOP]: { type: 'boolean', default: false },
  },
})
const asked = positionals.filter((word) => word !== 'gjs' && word !== 'node' && word !== 'display')
const isNode = positionals.includes('node')

function stop(message) {
  console.error(message)
  process.exit(2)
}

if (asked.length === 0 || !(Number(values.times) > 0))
  stop(`node scripts/test-one.mjs <path or name of a spec>… [gjs|node] [--times 1] [--${ON_DESKTOP}]`)
const found = asked.map((word) => {
  try {
    return findSpec(word)
  } catch (error) {
    return stop(error.message)
  }
})
const [{ folder }] = found
const specs = found.map(({ spec }) => spec)
if (found.some((one) => one.folder !== folder)) stop('Specs of several packages: run each package alone.')
const onScreen = specs.filter(needsScreen)
if (isNode && onScreen.length > 0) stop(`${onScreen.join(', ')} runs under GJS alone: its name says so.`)
const screen = onScreen.length > 0 ? screens(values[ON_DESKTOP])(specs.some(needsGl)) : { command: [], env: {} }

const dir = join(ROOT, folder)
mkdirSync(join(dir, 'dist'), { recursive: true })
const out = relative(dir, mkdtempSync(join(dir, 'dist/one-')))
const kind = onScreen.length > 0 ? 'display' : isNode ? 'node' : 'gjs'
const runtime = isNode ? 'node' : 'gjs'
process.on('exit', () => rmSync(join(dir, out), { recursive: true, force: true }))

const run = ([command, ...args], env = {}) =>
  new Promise((done) => {
    const child = spawn(command, args, { cwd: dir, env: { ...process.env, ...env }, stdio: 'inherit' })
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal))
    child.on('error', (error) => {
      console.error(`✗ ${error.message}`)
      done(1)
    })
    child.on('close', (code) => done(code ?? 1))
  })

const entry = writeEntry(dir, `${out}/entry.mts`, kind, new Map([['1', specs]]))
const asks = values.globals === 'tell' ? ['--verbose'] : values.globals ? ['--globals', values.globals] : []
const outfile = `${out}/test.${runtime}.mjs`
const builds = [
  ...(onScreen.length > 0 ? commandsForBuiltFiles(dir) : []),
  ['gjsify', 'build', entry, '--app', runtime, '--outfile', outfile, ...asks],
]
let built = 0
for (const build of builds) if (built === 0) built = await run(build)
const test = ['gjsify', 'test', '--no-build', '--runtime', runtime, '--entry', entry, '--outdir', out]
// GTK keeps the names a screen reader would get, as in the whole suite.
const command = [...screen.command, 'env', 'GTK_A11Y=test', ...test]
let status = built
for (let time = 1; status === 0 && time <= Number(values.times); time++) {
  status = await run(command, { ...RUN_LIMIT, ...screen.env })
  if (status !== 0 && time > 1) console.error(`✗ red the ${time}. time`)
}
process.exitCode = status
