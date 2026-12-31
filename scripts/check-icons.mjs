#!/usr/bin/env node
/**
 * Icon-name guard.
 *
 * Every `*-symbolic` icon name written in a .ts / .blp / .ui / .css file must
 * be either one of our own or listed in scripts/stock-icons.txt, the pinned
 * names known to exist in the Adwaita theme of the target GNOME runtime. A name
 * that is neither renders as a broken-image icon at runtime, and nothing else
 * reports it (this shipped for `emblem-ok-symbolic`, which Adwaita does not have).
 *
 * Our own lie where they are used: packages/gjs brings what a package names
 * (packages/gjs/data/icons/; the engine names some, too, and packages/gjs shows
 * them), the maker what it alone names (apps/maker-gjs/data/icons/). With all of
 * them in the maker, the storybook had none for a long time. The maker finds them
 * in its resource, so each has to be listed in there.
 *
 * Spec files are skipped: their icon strings are test fixtures, not UI.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SCAN_DIRS = ['apps', 'packages', 'games']
const SKIP_DIRS = new Set(['node_modules', 'dist', 'refs', '.git', 'bench'])
const SOURCE = /\.(ts|blp|ui|css)$/
const NAME = /[a-z][a-z0-9-]*-symbolic(?![a-z0-9-])/g

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) walk(path, out)
    else out.push(path)
  }
  return out
}

const files = SCAN_DIRS.flatMap((d) => walk(join(ROOT, d), []))
const iconsIn = (dir) =>
  files.filter((f) => f.startsWith(join(ROOT, dir)) && f.endsWith('.svg')).map((f) => basename(f, '.svg'))
const PACKAGE_ICONS = 'packages/gjs/data/icons/'
const MAKER_ICONS = 'apps/maker-gjs/data/icons/scalable/actions/'
const RESOURCE = 'apps/maker-gjs/data/org.pixelrpg.maker.data.gresource.xml'
const ofPackage = new Set(iconsIn(PACKAGE_ICONS))
const own = new Set([...ofPackage, ...iconsIn(MAKER_ICONS)])
const stock = new Set(
  readFileSync(join(ROOT, 'scripts/stock-icons.txt'), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#')),
)

const bad = []
for (const file of files) {
  if (!SOURCE.test(file) || file.endsWith('.spec.ts') || file.endsWith('.d.blp.ts')) continue
  const isInPackage = file.startsWith(join(ROOT, 'packages/'))
  const brought = isInPackage ? ofPackage : own
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    for (const name of line.match(NAME) ?? []) {
      if (brought.has(name) || stock.has(name)) continue
      const why = isInPackage && own.has(name) ? ` (only the maker brings it: move it to ${PACKAGE_ICONS})` : ''
      bad.push(`${file.slice(ROOT.length)}:${i + 1}  ${name}${why}`)
    }
  })
}

if (bad.length > 0) {
  console.error('Icon names that are neither our own nor in scripts/stock-icons.txt:\n')
  for (const b of bad) console.error(`  ${b}`)
  console.error(`\nAdd an SVG to ${PACKAGE_ICONS}, or to ${MAKER_ICONS} for the maker alone, or use a stock name.`)
  process.exit(1)
}

const resource = readFileSync(join(ROOT, RESOURCE), 'utf8')
const unlisted = [...own].filter((name) => !resource.includes(`icons/scalable/actions/${name}.svg`))
if (unlisted.length > 0) {
  console.error(`The maker does not find these icons, for they are not in ${RESOURCE}:\n  ${unlisted.join('\n  ')}`)
  process.exit(1)
}
console.log(`check:icons ok (${own.size} our own, ${stock.size} stock)`)
