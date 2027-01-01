#!/usr/bin/env node
/**
 * Spec guard: no test is left out without a word.
 *
 * Every `*.spec.ts` in the `src` of a package runs; nobody has to list it
 * (`specs.mjs`). The runners are red for a spec that says nothing or has no
 * test. This guard (exit 1) finds in a moment what is wrong with the text of
 * one, before anything is bundled:
 *
 * - no default export, so nothing of it could run
 * - `describe`/`it`/`on` at the top level: that runs on import, in every process
 * - in one that needs a screen: a bare `return` or an `if (…) await it(…)` on a
 *   condition of the display, which drops tests without a word
 * - a package whose `test` script never runs its specs, or not those that need a screen
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hasDefaultExport, needsScreen, packagesWithSpecs, specsIn } from './specs.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

/** A test left out by a condition on the display, without an `it.skip` that says it. */
const SILENT_SKIP =
  /\bif \([^\n]*(?:[Dd]isplay|[Dd]ialogs|isGjs)[^\n]*\)\s*(?:\{\s*)?(?:return\b|(?:await )?(?:it|describe)\()/

function checkSpec(path) {
  const source = readFileSync(join(ROOT, path), 'utf8')
  if (!hasDefaultExport(source)) problems.push(`${path} has no default export, so none of its tests would run`)
  if (/^(await )?(describe|it|on)[.(]/m.test(source))
    problems.push(`${path} calls describe/it/on outside its default export: it runs in every process`)
  if (needsScreen(path) && SILENT_SKIP.test(source))
    problems.push(`${path} leaves tests out without a word: say it with \`it.skip('needs …')\``)
}

const withScreen = packagesWithSpecs('display')
const without = packagesWithSpecs('gjs')
let count = 0
for (const folder of new Set([...without, ...withScreen])) {
  const specs = specsIn(join(ROOT, folder))
  count += specs.length
  for (const spec of specs) checkSpec(`${folder}/${spec}`)

  const { scripts = {} } = JSON.parse(readFileSync(join(ROOT, folder, 'package.json'), 'utf8'))
  /** What `test` runs, with the scripts it calls. */
  const test = `${scripts.test} ${String(scripts.test).replace(/gjsify run (\S+)/g, (_, name) => scripts[name] ?? '')}`
  if (without.includes(folder) && !test.includes('run-test-parts.mjs'))
    problems.push(`${folder}: the \`test\` script does not call run-test-parts.mjs`)
  if (withScreen.includes(folder) && !test.includes('run-display-tests.mjs'))
    problems.push(`${folder}: the \`test\` script does not call run-display-tests.mjs`)

  for (const file of ['src/test.mts', 'src/test.display.mts']) {
    if (existsSync(join(ROOT, folder, file))) console.log(`${folder}/${file} is read by nobody any more: git rm it`)
  }
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`)
  process.exit(1)
}
console.log(`✓ ${count} specs, each with a default export and none that leaves tests out without a word`)
