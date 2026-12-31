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
const PLACEHOLDER = /%(\d+\\?\$)?[a-z]|\{\w+\}/
const IS_FINE = /^(\([^)]*\)\s*(:\s*\w+\s*)?=>|\w+\s*=>|String\(|'[^'$]*'|"[^"$]*")/

let count = 0
for (const dir of ['packages', 'apps']) {
  for (const path of sources(join(root, dir))) {
    const text = readFileSync(path, 'utf8')
    for (const match of text.matchAll(FILL)) {
      if (!PLACEHOLDER.test(match[1])) continue
      count++
      if (IS_FINE.test(text.slice(match.index + match[0].length))) continue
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
