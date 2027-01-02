#!/usr/bin/env node
/**
 * `break-it.mjs` says what is true. Somebody who reads "noticed" looks no further,
 * so it must not say that of a change no test was red for, nor of a run that
 * failed for another reason. Three changes go through it, one for each answer, and
 * lists it has to refuse; and nothing of it may be left in the checkout.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const FILE = 'packages/drawing/src/comes-again.ts'
const SPEC = 'packages/drawing/src/comes-again.spec.ts'
const source = readFileSync(join(ROOT, FILE), 'utf8')
const home = mkdtempSync(join(tmpdir(), 'check-break-it-'))
process.on('exit', () => rmSync(home, { recursive: true, force: true }))
const problems = []

/** Gives it a list, and answers with what it said and its exit code. */
function breakIt(changes) {
  const list = join(home, 'list.json')
  writeFileSync(list, JSON.stringify(changes))
  const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/break-it.mjs', list], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return { status, said: `${stdout}${stderr}` }
}
function expect(what, { status, said }, code, ...words) {
  const missing = words.filter((word) => !said.includes(word))
  if (status !== code) problems.push(`${what}: it ended with ${status} and not with ${code}:\n${said}`)
  else if (missing.length > 0) problems.push(`${what}: it did not say "${missing.join('", "')}":\n${said}`)
}

const from = 'b !== a + 1'
const change = { file: FILE, from, specs: [SPEC] }
const red = { ...change, name: 'A', to: 'b === a + 1' }
expect(
  'one change for each answer',
  breakIt([red, { ...change, name: 'B', to: 'b !== 1 + a' }, { ...change, name: 'C', to: 'b !==' }]),
  1,
  '✔ noticed  A',
  '✖ NOBODY NOTICES  B',
  '? PROVES NOTHING  C',
  '1 of 3 noticed',
)
const refused = [
  { ...change, from: 'this is not in there', to: '' },
  { ...change, from: 'const', to: 'let' },
  { ...change, to: from },
  { ...change, file: '../outside.ts', to: '' },
  { ...change, to: '', specs: ['no-such-spec'] },
]
for (const one of refused) expect(`a wrong change (${JSON.stringify(one)})`, breakIt([red, one]), 2, '2. ')
if (readFileSync(join(ROOT, FILE), 'utf8') !== source) problems.push(`${FILE} is not as it was`)

if (problems.length > 0) {
  console.error(`✗ scripts/break-it.mjs:\n\n${problems.join('\n\n')}`)
  process.exit(1)
}
console.log('✓ break-it.mjs tells a red test from no red test and from a run that failed')
