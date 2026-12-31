#!/usr/bin/env node
/**
 * Size guard: the largest source files only shrink.
 *
 * Everything new wants a few lines in the window or the store, so they grow
 * for ever, and all branches meet there and collide. Each of them has a limit
 * in lines, and no other file may become that large.
 *
 * Fails (exit 1) for a file over its limit, and for one on the list that is
 * gone or not large any more. A pull request that takes something out lowers
 * the limit to the new length.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** From here on a file needs a limit of its own. */
const LARGE = 2000

/** The window and the view have a few lines of room for the branches that were under way when this guard came. */
const LIMITS = {
  'apps/maker-gjs/src/services/project-store.ts': 3031,
  'apps/maker-gjs/src/widgets/application-window.ts': 4790,
  'apps/maker-gjs/src/widgets/scene-editor-view.ts': 2710,
  'packages/gjs/src/widgets/editor/event-action-list-editor.ts': 2421,
}

const ADVICE = `
Do not raise the limit. Take something out first: what belongs together goes into a module
of its own, with its imports, its signals, its actions and its start and stop. See
apps/maker-gjs/src/services/map-verbs.ts and store-notices.ts for how the window does it.
Then lower the limit in scripts/check-large-files.mjs to the new length.`

const SKIPPED = new Set(['node_modules', 'dist', 'build'])
const IS_COUNTED = /(?<!\.(spec|probe|fixture|rig|test-data|d|d\.blp))\.ts$/

function* sourcesIn(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (SKIPPED.has(entry.name)) continue
    const path = join(folder, entry.name)
    if (entry.isDirectory()) yield* sourcesIn(path)
    else if (IS_COUNTED.test(entry.name)) yield path
  }
}

const lengths = new Map()
for (const folder of ['packages', 'apps']) {
  for (const path of sourcesIn(join(ROOT, folder))) {
    lengths.set(relative(ROOT, path), readFileSync(path, 'utf8').split('\n').length - 1)
  }
}

const tooLong = [...lengths].flatMap(([name, lines]) => {
  const limit = LIMITS[name] ?? LARGE
  return lines > limit ? [`${name}: ${lines} lines, and the limit is ${limit}`] : []
})
const offTheList = Object.keys(LIMITS)
  .filter((name) => (lengths.get(name) ?? 0) <= LARGE)
  .map((name) => `${name} is gone or not large any more: take it off the list in scripts/check-large-files.mjs`)

if (tooLong.length > 0) console.error([...tooLong, ADVICE].join('\n'))
if (offTheList.length > 0) console.error(offTheList.join('\n'))
if (tooLong.length + offTheList.length > 0) process.exit(1)
console.log(`check:large-files: ${Object.keys(LIMITS).length} large files are within their limits`)
