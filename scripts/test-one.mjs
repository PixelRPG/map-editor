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
 * Only what the spec needs is bundled. It gets the time limits, the throwaway
 * home and the screen it has in the whole suite. Several runs side by side do
 * not disturb each other.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { ON_DESKTOP, screens } from './screen.mjs'
import { needsGl, needsScreen, packagesWithSpecs, specsIn, writeEntry } from './specs.mjs'
import { RUN_LIMIT } from './test-parts.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { times: { type: 'string', default: '1' }, [ON_DESKTOP]: { type: 'boolean', default: false } },
})
const asked = positionals.filter((word) => word !== 'gjs' && word !== 'node' && word !== 'display')
const isNode = positionals.includes('node')
const folders = new Set([...packagesWithSpecs('gjs'), ...packagesWithSpecs('display')])
const all = [...folders].flatMap((folder) => specsIn(join(ROOT, folder)).map((spec) => ({ folder, spec })))

function stop(message) {
  console.error(message)
  process.exit(2)
}

/** The spec somebody means: by its path from here or from the root, or by its name. */
function find(word) {
  const paths = [relative(ROOT, resolve(word)), word]
  const nameOf = ({ spec }) => spec.slice(spec.lastIndexOf('/') + 1)
  const exact = all.filter(({ folder, spec }) => paths.includes(`${folder}/${spec}`))
  const named = all.filter((one) => nameOf(one) === word || nameOf(one).split('.')[0] === word)
  const found = exact.length > 0 ? exact : named
  if (found.length === 0) stop(`No spec is called ${word}.`)
  if (found.length > 1)
    stop(`${word} may be one of these:\n${found.map(({ folder, spec }) => `  ${folder}/${spec}`).join('\n')}`)
  return found[0]
}

if (asked.length === 0 || !(Number(values.times) > 0))
  stop(`node scripts/test-one.mjs <path or name of a spec>… [gjs|node] [--times 1] [--${ON_DESKTOP}]`)
const found = asked.map(find)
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
const built = await run(['gjsify', 'build', entry, '--app', runtime, '--outfile', `${out}/test.${runtime}.mjs`])
const test = ['gjsify', 'test', '--no-build', '--runtime', runtime, '--entry', entry, '--outdir', out]
// GTK keeps the names a screen reader would get, as in the whole suite.
const command = [...screen.command, 'env', 'GTK_A11Y=test', ...test]
let status = built
for (let time = 1; status === 0 && time <= Number(values.times); time++) {
  status = await run(command, { ...RUN_LIMIT, ...screen.env })
  if (status !== 0 && time > 1) console.error(`✗ red the ${time}. time`)
}
process.exitCode = status
