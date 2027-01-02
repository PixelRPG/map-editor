/**
 * What the specs on a screen read of their package and no checkout has: the maker's icons
 * and the schema of its settings. The runners make them first, whatever was built before.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const MAKE = ['build:resources', 'build:schemas']

/** The commands that make them, to run in the folder `dir` of a package; none where it has none. */
export function commandsForBuiltFiles(dir) {
  const { scripts = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  return MAKE.filter((name) => scripts[name]).map((name) => ['gjsify', 'run', name])
}
