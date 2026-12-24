#!/usr/bin/env node
// Guard: every number row goes through `calmNumberRow`, or a finger that
// scrolls past it changes its number. Code wraps `new Adw.SpinRow(...)` in
// the call; a template's row is passed to it by the class (`this._<id>`).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const problems = []

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sources(path)
    else if (/\.(ts|blp)$/.test(entry.name) && !/\.(d\.blp|spec|probe)\.ts$/.test(entry.name)) yield path
  }
}

for (const dir of ['packages', 'apps']) {
  for (const path of sources(join(root, dir))) {
    const text = readFileSync(path, 'utf8')
    const name = relative(root, path)
    if (/(new |^\s*)Gtk\.SpinButton\b/m.test(text))
      problems.push(`${name}: use an Adw.SpinRow, not a bare Gtk.SpinButton`)
    if (path.endsWith('.blp')) {
      const tsPath = path.replace(/\.blp$/, '.ts')
      const ts = existsSync(tsPath) ? readFileSync(tsPath, 'utf8') : ''
      for (const [, id] of text.matchAll(/Adw\.SpinRow\s+(\w*)/g)) {
        if (!id || !ts.includes(`calmNumberRow(this._${id})`)) {
          problems.push(`${name}: row "${id}" is not passed to calmNumberRow in ${relative(root, tsPath)}`)
        }
      }
    } else {
      for (const match of text.matchAll(/new Adw\.SpinRow\b/g)) {
        if (!/calmNumberRow\(\s*$/.test(text.slice(0, match.index))) {
          problems.push(`${name}: wrap new Adw.SpinRow in calmNumberRow`)
        }
      }
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check:number-rows: every number row is calm')
