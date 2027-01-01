#!/usr/bin/env node
/**
 * Node guard: what a spec of `src/test.mts` imports does not lead to `gettext` or
 * to the widgets, unless it is a `*.gjs.spec.ts`.
 *
 * The same entry is bundled for Node. With a static import of `gettext` left in
 * it the bundler takes `@gjsify/node-gi`, which is not installed, and every
 * part of the suite ends before its first line. Nobody sees that who runs the
 * new spec in GJS alone.
 *
 * Fails (exit 1) with the way there. Let the caller pass the words or the
 * language in, import a module without widgets (`@pixelrpg/gjs/placeholders`),
 * or make it a `*.gjs.spec.ts` when it is about GTK.
 */
import { readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packagesWithTests } from './test-parts.mjs'
import { importsOf } from './value-imports.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PACKAGES = ['drawing', 'engine', 'gjs', 'home-line']
/** Its index is all widgets, and each of them says something. */
const WIDGETS = join(ROOT, 'packages/gjs/src/index.ts')

const exportsOf = Object.fromEntries(
  PACKAGES.map((name) => [
    `@pixelrpg/${name}`,
    {
      dir: join(ROOT, 'packages', name),
      ...JSON.parse(readFileSync(join(ROOT, 'packages', name, 'package.json'), 'utf8')),
    },
  ]),
)

const files = new Map()
/** A file as it is in the sources, or `null`. */
function sourceOf(target) {
  const known = files.get(target)
  if (known !== undefined) return known
  const file =
    [target, `${target}.ts`, `${target}/index.ts`].find((one) => statSync(one, { throwIfNoEntry: false })?.isFile()) ??
    null
  files.set(target, file)
  return file
}

/** The file behind what `from` imports, `null` for what is not ours. */
function fileOf(specifier, from) {
  if (specifier.startsWith('.')) {
    return sourceOf(join(dirname(from), specifier).replace(/\.js$/, '.ts'))
  }
  const [, name, path] = specifier.match(/^(@pixelrpg\/[^/]+)(\/.*)?$/) ?? []
  const entry = exportsOf[name]?.exports?.[`.${path ?? ''}`]
  const file = typeof entry === 'string' ? entry : Object.values(entry ?? {}).find((one) => typeof one === 'string')
  return file ? join(exportsOf[name].dir, file) : null
}

/** Who imports a file, so that each is read once for all specs. */
const importers = new Map()
/** Where a way ends, and with what. */
const ends = new Map()
const specs = new Set()

for (const folder of packagesWithTests()) {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, folder, 'package.json'), 'utf8'))
  if (/--runtime gjs\b/.test(scripts.test)) continue
  const entry = join(ROOT, folder, 'src/test.mts')
  for (const specifier of importsOf(entry)) {
    const spec = fileOf(specifier, entry)
    if (spec?.endsWith('.spec.ts') && !spec.endsWith('.gjs.spec.ts')) specs.add(spec)
  }
}

// A set goes on over what is added meanwhile.
const reached = new Set(specs)
for (const at of reached) {
  if (at === WIDGETS) {
    ends.set(at, [])
    continue
  }
  for (const specifier of importsOf(at)) {
    if (specifier === 'gettext') ends.set(at, ['gettext'])
    const file = fileOf(specifier, at)
    if (!file) continue
    importers.set(file, [...(importers.get(file) ?? []), at])
    reached.add(file)
  }
}

/** From the end back to every spec that leads there, each by its shortest way. */
const ways = []
for (const [end, rest] of ends) {
  const next = new Map([[end, null]])
  for (const at of next.keys()) {
    for (const importer of importers.get(at) ?? []) if (!next.has(importer)) next.set(importer, at)
    if (!specs.has(at)) continue
    const way = []
    for (let one = at; one; one = next.get(one)) way.push(relative(ROOT, one))
    ways.push([...way, ...rest])
  }
}

if (ways.length > 0) {
  console.error('The Node bundle of these specs would need GTK, and every test of the package fails with them:')
  for (const way of ways) console.error(`  ${way.join('\n    → ')}`)
  process.exit(1)
}
console.log(`check-node-tests: ${specs.size} specs, none leads to gettext or the widgets.`)
