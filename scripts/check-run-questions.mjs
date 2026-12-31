#!/usr/bin/env node
/**
 * Question guard: nobody asks a scene for one of its two mode markers.
 *
 * A scene answers three questions (`packages/engine/src/services/runtime-mode.ts`):
 * whether its world is alive, whether somebody plays at this device, whether
 * the tools are here. Two markers write the answers down. A file that reads a
 * marker by its name answers all three with one of them, and that is right
 * only as long as Play and Stop turn both markers together. With somebody who
 * builds in a world that is alive it is wrong in silence: their keys move the
 * hero, or their brush does nothing.
 *
 * Fails (exit 1) for every file of the app or the engine that names a marker,
 * or the pair `applyRuntimeMode`, which is for specs. Ask `isWorldAlive`,
 * `isPlayedHere` or `areToolsHere` instead, hear `whenWorldTurns`,
 * `whenPlayTurns` or `whenToolsTurn`, and turn with `setWorldAlive` and
 * `setToolsHere`. Specs and their fixtures may still set up a scene by a marker.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ENGINE = 'packages/engine/src'

/** Where the markers are made, written and listed among all that a scene keeps. */
const MAY_NAME_THEM = [
  `${ENGINE}/components/runtime-mode.component.ts`,
  `${ENGINE}/components/editor-mode.component.ts`,
  `${ENGINE}/services/runtime-mode.ts`,
  `${ENGINE}/play-line/how-state-crosses.ts`,
]
const NAMES = /\b(RuntimeModeComponent|EditorModeComponent|applyRuntimeMode)\b/
const IS_FOR_SPECS = /\.(spec|fixture|rig|probe)\.ts$/
const SKIPPED = new Set(['node_modules', 'dist', 'build'])

function* sourcesIn(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIPPED.has(entry.name)) continue
    const path = join(folder, entry.name)
    if (entry.isDirectory()) yield* sourcesIn(path)
    else if (/\.m?ts$/.test(entry.name) && !entry.name.endsWith('.d.ts')) yield path
  }
}

const missing = MAY_NAME_THEM.filter((file) => !existsSync(join(ROOT, file)))
if (missing.length > 0) {
  console.error(`check-run-questions: ${missing.join(', ')} is not there any more; update this script.`)
  process.exit(1)
}

const found = []
let looked = 0
for (const top of ['packages', 'apps']) {
  for (const path of sourcesIn(join(ROOT, top))) {
    const file = relative(ROOT, path)
    if (IS_FOR_SPECS.test(file) || MAY_NAME_THEM.includes(file)) continue
    looked++
    readFileSync(path, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        const name = line.match(NAMES)?.[1]
        if (name) found.push(`  ${file}:${index + 1}  ${name}`)
      })
  }
}
if (looked === 0) {
  console.error('check-run-questions: found no source to look at; update this script.')
  process.exit(1)
}
if (found.length > 0) {
  console.error('These lines name a mode marker of a scene, also in a comment:')
  console.error(found.join('\n'))
  console.error(
    `\nAsk the question you mean (isWorldAlive, isPlayedHere, areToolsHere in ${ENGINE}/services/runtime-mode.ts);` +
      ' see docs/concepts/runtime-modes.md § The three questions.',
  )
  process.exit(1)
}
console.log(`check-run-questions: ${looked} files ask by a question, none by a marker.`)
