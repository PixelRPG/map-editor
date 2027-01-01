#!/usr/bin/env node
/**
 * Circle guard: no command of the engine leads, by what it imports, to a file
 * that reads `SomeCommand.KIND` as soon as it is loaded.
 *
 * Such a file may otherwise run before the class is there, and the app or a
 * test ends with `can't access property "KIND"` before its first line. Whether
 * it does depends on which file is loaded first, so the suites can be green and
 * one spec by itself is not.
 *
 * Fails (exit 1) with the way from the command to that file. Import the one
 * `*.command.ts` instead of `commands/index.ts`, which loads them all.
 */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importsOf } from './value-imports.mjs'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages/engine/src')

/** They read the kinds of commands as they are loaded. */
const READ_AT_ONCE = ['commands/registry.ts', 'sync/removed-under.ts']

const filesOf = (file) =>
  importsOf(join(SRC, file))
    .filter((path) => path.startsWith('.'))
    .map((path) => normalize(join(dirname(file), path)))
    .flatMap((target) => {
      const there = [target, `${target}.ts`, `${target}/index.ts`].find((one) =>
        statSync(join(SRC, one), { throwIfNoEntry: false })?.isFile(),
      )
      return there ? [there] : []
    })

/** The shortest way from `file` to one that reads at once, or null. */
function wayFrom(file) {
  const from = new Map([[file, null]])
  for (const at of from.keys()) {
    if (READ_AT_ONCE.includes(at)) {
      const way = []
      for (let one = at; one; one = from.get(one)) way.unshift(one)
      return way
    }
    for (const next of filesOf(at)) if (!from.has(next)) from.set(next, at)
  }
  return null
}

const commands = readdirSync(join(SRC, 'commands'))
  .filter((name) => name.endsWith('.command.ts'))
  .map((name) => `commands/${name}`)
const missing = READ_AT_ONCE.filter((file) => !existsSync(join(SRC, file)))
if (commands.length === 0 || missing.length > 0) {
  console.error(
    `check-command-circle: nothing to look at (${missing.join(', ') || 'no commands'}); update this script.`,
  )
  process.exit(1)
}
const ways = commands.map(wayFrom).filter(Boolean)
if (ways.length > 0) {
  console.error('These commands lead to a file that reads the names of commands before they are there:')
  for (const way of ways) console.error(`  ${way.join('\n    → ')}`)
  process.exit(1)
}
console.log(`check-command-circle: ${commands.length} commands, no circle.`)
