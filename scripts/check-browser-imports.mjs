#!/usr/bin/env node
/**
 * Browser guard: `packages/drawing`, `packages/engine` and `apps/game-browser` run in a browser,
 * so their code imports nothing that only GJS or Node has.
 *
 * Fails (exit 1) on `gi://`, `resource://`, `@girs/*`, GJS' own modules, a Node
 * builtin with or without `node:`, and the `imports.` global. Specs, their
 * fixtures and test entries run elsewhere and may.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCES = ['packages/drawing/src', 'packages/engine/src', 'apps/game-browser/src']
const TESTS = /\.(spec|fixture)\.ts$|\.browser\.ts$|(^|\/)(test[.\w-]*|node-test-globals)\.m?ts$|\.d\.ts$/
const GJS_MODULES = ['system', 'gettext', 'cairo']

const SPECIFIER = /(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*(['"`])([^'"`\n]+)\1/g
const LEGACY = /(?<![\w.$])(?:globalThis\.)?imports\.(?:gi|system|gettext|cairo|byteArray|lang|mainloop)\b/

const isForeign = (specifier) =>
  /^(gi|resource|node):/.test(specifier) ||
  specifier.startsWith('@girs/') ||
  GJS_MODULES.includes(specifier) ||
  builtinModules.includes(specifier.split('/')[0])

/** The code without its comments, line by line as before. */
const withoutComments = (code) =>
  code.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, '')).replace(/(^|\s)\/\/.*$/gm, '$1')

const found = []
let files = 0
for (const source of SOURCES) {
  for (const name of readdirSync(join(ROOT, source), { recursive: true })) {
    if (!/\.m?ts$/.test(name) || TESTS.test(name)) continue
    files++
    const code = withoutComments(readFileSync(join(ROOT, source, name), 'utf8'))
    const report = (index, what) =>
      found.push(`${source}/${name}:${code.slice(0, index).split('\n').length} uses ${what}`)
    for (const match of code.matchAll(SPECIFIER)) if (isForeign(match[2])) report(match.index, `"${match[2]}"`)
    const legacy = LEGACY.exec(code)
    if (legacy) report(legacy.index, `"${legacy[0]}"`)
  }
}

if (found.length) {
  console.error('A browser has none of this. Let the host pass it in, as it does the save store:')
  for (const line of found) console.error(`  ${line}`)
  process.exit(1)
}
console.log(`check-browser-imports: ${files} files, nothing of GJS or Node.`)
