#!/usr/bin/env node
// Guard: whoever fills a `%s` or `{name}` with `.replace` hands over a function
// (`.replace('%s', () => name)`). `String.replace` reads `$&`, `$$` and more in a
// plain string, so a map called "A$&B" would come out as "A%sB". A literal
// without a `$` and `String(<number>)` are fine. More than one value goes in with
// `fillPlaceholders`, or a name with a `%s` in it takes the next one.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const problems = []

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* sources(path)
    else if (/\.m?ts$/.test(entry.name) && !entry.name.endsWith('.d.ts')) yield path
  }
}

const FILL = /\.replace(?:All)?\(\s*('[^'\n]*'|"[^"\n]*"|\/(?:\\.|[^/\n])+\/[a-z]*)\s*,\s*/g
const IN_STRING = /%(\d+\$)?[a-z]|\{\w+\}/
// In an expression `{4}` counts letters and `\p{M}` names a kind of them: a brace of the text has a backslash.
const IN_EXPRESSION = /%(\d+\\\$|\(?\\d\+?\)?\\\$)?(\[[a-z]+\]|[a-z])|\\\{[^{}]+\\\}/
const IS_FINE = /^(\([^)]*\)\s*(:\s*\w+\s*)?=>|\w+\s*=>|String\(|'[^'$]*'|"[^"$]*")/

/** Whether what stands behind `match` would be read as a pattern: `null` where no text is filled. */
function isRisky(match, text) {
  const [all, wanted] = match
  if (!(wanted.startsWith('/') ? IN_EXPRESSION : IN_STRING).test(wanted)) return null
  return !IS_FINE.test(text.slice(match.index + all.length))
}

// Asked for a function where `$1` is a group, this guard once broke two places. So it tries itself first.
const SHAPES = [
  ["x.replace('{name}', name)", true],
  ["x.replace('%s', name)", true],
  ["x.replace('%1$s', name)", true],
  ['x.replace(/%s/g, name)', true],
  ['x.replace(/%[sd]/g, name)', true],
  [String.raw`x.replace(/%(\d+)\$s/g, name)`, true],
  [String.raw`x.replace(/\{name\}/g, name)`, true],
  ["x.replace('%s', () => name)", false],
  ["x.replace('%d', String(count))", false],
  ["x.replace(/^(.{4})(?=.)/, '$1 ')", null],
  [String.raw`x.replace(/(\p{M}{2})\p{M}+/gu, '$1')`, null],
]
for (const [text, expected] of SHAPES) {
  const [match] = text.matchAll(FILL)
  if (!match || isRisky(match, text) !== expected) problems.push(`this guard misreads ${text}`)
}

let count = 0
for (const dir of ['packages', 'apps']) {
  for (const path of sources(join(root, dir))) {
    const text = readFileSync(path, 'utf8')
    for (const match of text.matchAll(FILL)) {
      const risky = isRisky(match, text)
      if (risky === null) continue
      count++
      if (!risky) continue
      const line = text.slice(0, match.index).split('\n').length
      problems.push(`${relative(root, path)}:${line}: fill ${match[1]} with a function, \`() => …\``)
    }
  }
}

// None at all means that the search is broken.
if (count === 0) problems.push('found no text that is filled')
if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`check:filled-texts: ${count} places take a name as it is`)
