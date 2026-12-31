#!/usr/bin/env node
// Guard: every dialog the apps make goes through `discardWhenClosed` (or `enterPressesBlue`, which does it), or a widget in
// it can write into freed memory later (`packages/gjs/src/utils/last-focus.ts`): every `Adw.Dialog` has breakpoints inside.
// The call stands around the `new …(...)`, or takes the name it was given before that name is given again, or `this` in
// the class itself.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
/** Made once and opened again and again: `TogetherController.release` disposes it. */
const KEPT = new Set(['TogetherDialog'])
const DISCARD = '(?:discardWhenClosed|enterPressesBlue)\\(\\s*'

const texts = new Map()
for (const dir of ['packages/gjs/src', 'apps/maker-gjs/src']) {
  for (const file of readdirSync(join(root, dir), { recursive: true })) {
    if (/\.ts$/.test(file) && !/\.(d\.blp|d|spec|probe|story|test-data|fixture)\.ts$/.test(file))
      texts.set(`${dir}/${file}`, readFileSync(join(root, dir, file), 'utf8'))
  }
}

const dialogs = new Set(['Adw\\.\\w*Dialog'])
const own = new Set()
for (const text of texts.values()) {
  for (const [, name] of text.matchAll(/class (\w+) extends Adw\.\w*Dialog\b/g)) {
    // One that sees to itself needs nothing from whoever makes it.
    if (new RegExp(`${DISCARD}this\\b`).test(text) || KEPT.has(name)) own.add(name)
    else dialogs.add(name)
  }
}

/** Whether `name` is discarded in `text` before it is given to the next dialog. */
function isDiscarded(name, text) {
  const [its] = text.split(new RegExp(`\\b${name}(?::[^=\\n]*)?\\s*=(?!=)`))
  return new RegExp(`${DISCARD}${name}\\b`).test(its)
}

const problems = []
const made = new RegExp(`new (${[...dialogs].join('|')})\\(|(Adw\\.\\w*Dialog)\\.new\\w*\\(`, 'g')
for (const [file, text] of texts) {
  for (const match of text.matchAll(made)) {
    const before = text.slice(0, match.index)
    const name = /([\w.]+)(?::[^=\n]*)?\s*=\s*$/.exec(before)?.[1]
    const isWrapped = new RegExp(`${DISCARD}$`).test(before)
    if (!isWrapped && !(name && isDiscarded(name.replaceAll('.', '\\.'), text.slice(match.index))))
      problems.push(
        `${file}:${before.split('\n').length}: ${match[1] ?? match[2]} does not go through discardWhenClosed`,
      )
  }
}

if (own.size === 0) problems.push('no dialog class found: this guard looks in the wrong place')
if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log('check:dialogs: every dialog is thrown away the right way')
