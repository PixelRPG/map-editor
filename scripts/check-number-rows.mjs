#!/usr/bin/env node
// Guard: every number row goes through `calmNumberRow` and every slider
// through `calmScale`, or a finger or wheel that scrolls past changes its
// value. Code wraps the `new …(...)` in the call; a template's widget is
// passed to it by the class (`this._<id>`).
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
    for (const [widget, calm, what] of [
      ['Adw.SpinRow', 'calmNumberRow', 'row'],
      ['Gtk.Scale', 'calmScale', 'slider'],
    ]) {
      const type = widget.replace('.', '\\.')
      if (path.endsWith('.blp')) {
        const tsPath = path.replace(/\.blp$/, '.ts')
        const ts = existsSync(tsPath) ? readFileSync(tsPath, 'utf8') : ''
        // A declaration, not a mention in a comment or a binding.
        for (const [, id] of text.matchAll(new RegExp(`${type}(?:\\s+(\\w+))?\\s*\\{`, 'g'))) {
          if (!id || !ts.includes(`${calm}(this._${id})`)) {
            problems.push(`${name}: ${what} "${id ?? ''}" is not passed to ${calm} in ${relative(root, tsPath)}`)
          }
        }
      } else {
        for (const match of text.matchAll(new RegExp(`new ${type}\\b|${type}\\.new\\w*\\(`, 'g'))) {
          if (!new RegExp(`${calm}\\(\\s*$`).test(text.slice(0, match.index))) {
            problems.push(`${name}: wrap new ${widget} in ${calm}`)
          }
        }
      }
    }
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check:number-rows: every number row and slider is calm')
