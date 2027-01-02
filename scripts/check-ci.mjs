#!/usr/bin/env node
/**
 * No suite and no guard drops out of CI without a word.
 *
 * `ci.yml` is cut to answer fast: suites of several packages share a step, a
 * browser plays in another job, steps run in the background. Whoever moves one
 * can lose it, and everything stays green. This guard fails (exit 1) when one of
 * these is not in there, outside a comment:
 *
 * - the specs of every package, those that need a screen (every share of them, and each part in one), `src/test.browser.mts`
 * - every `scripts/check-*.mjs`, and every other `check:*` of the root
 * - the play in every browser `play-in-browser.mjs` knows, and two devices that find each other in each and in GJS, somebody without the app in each, the slow one, the beginning of `games/harvest` alone and for two, the app itself
 *
 * and when a step could be left out or be red without turning the run red, or
 * when a type-check or a build writes the barrels before they are looked at.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sharesOf } from './shares.mjs'
import { packagesWithSpecs, specsFor } from './specs.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const lines = read('.github/workflows/ci.yml')
  .split('\n')
  .filter((line) => !/^\s*#/.test(line))
const ci = lines.join('\n')
const problems = []
const need = (isThere, what) => {
  if (!isThere) problems.push(`${what} does not run in ci.yml`)
}
/** Whether a line has all of `words`, in this order and each as a whole. */
const runs = (...words) => {
  const [first, ...rest] = words.map((word) => word.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'))
  const pattern = new RegExp(`(^|\\s)${[first, ...rest].join('(\\s.*)?\\s')}(\\s|$)`)
  return lines.some((line) => pattern.test(line))
}

for (const folder of packagesWithSpecs()) {
  const { name } = JSON.parse(read(`${folder}/package.json`))
  const isRun = runs('node scripts/run-test-parts.mjs', folder) || runs(`gjsify workspace ${name} test`)
  need(isRun, `the specs of ${folder}`)
}
for (const folder of packagesWithSpecs().filter((one) => existsSync(join(ROOT, one, 'src/test.browser.mts')))) {
  const { name } = JSON.parse(read(`${folder}/package.json`))
  need(runs(`gjsify workspace ${name} run test:browser`), `${folder}/src/test.browser.mts`)
}
if (packagesWithSpecs('display').length > 0) {
  // `--here` takes the display that is there, and without one every test skips.
  const asked = lines.flatMap(
    (line) => line.match(/node scripts\/run-display-tests\.mjs(?: --share (\d+\/\d+))?\s*$/) ?? [],
  )
  const shares = asked.filter((_, index) => index % 2 === 1).map((share) => share ?? '1/1')
  const of = Number(shares[0]?.split('/')[1] ?? 1)
  const given = sharesOf(of)
  given.forEach((_, index) => {
    const times = shares.filter((share) => share === `${index + 1}/${of}`).length
    if (times !== 1)
      problems.push(`The display tests of share ${index + 1}/${of} run ${times} times in ci.yml, not once`)
  })
  if (shares.length > of)
    problems.push(`The display tests are asked for as ${shares.join(', ')}, which is not one whole`)
  for (const folder of packagesWithSpecs('display')) {
    const said = given.flatMap((share) => [...(share.get(folder)?.values() ?? [])].flat()).sort()
    const all = specsFor(join(ROOT, folder), 'display').sort()
    const lost = all.filter((spec) => !said.includes(spec))
    if (lost.length > 0) problems.push(`No share of the display tests has ${folder}: ${lost.join(', ')}`)
    if (said.length > all.length) problems.push(`Two shares of the display tests have the same specs of ${folder}`)
  }
}

const guards = readdirSync(join(ROOT, 'scripts')).filter((file) => /^check-.*\.mjs$/.test(file))
for (const guard of guards) need(runs(`node scripts/${guard}`), `scripts/${guard}`)
/** Guards that are no script of ours, and what CI calls instead of the name. */
const OTHERS = {
  check: 'gjsify foreach check -v -t',
  'check:barrels-clean': 'gjsify foreach check:barrels -v -t',
  'check:blp-types': 'gjsify blueprint types --check packages apps',
  'check:format': 'biome ci packages apps scripts',
}
for (const [name, command] of Object.entries(JSON.parse(read('package.json')).scripts)) {
  if (!/^check(:|$)/.test(name)) continue
  const script = command.match(/^node (scripts\/check-.*\.mjs)$/)?.[1]
  if (script) {
    if (!existsSync(join(ROOT, script))) problems.push(`${name} runs ${script}, which is not there`)
  } else if (!OTHERS[name]) {
    problems.push(`${name} is new: say in scripts/check-ci.mjs how ci.yml runs it`)
  } else need(ci.includes(OTHERS[name]), `${name} ("${OTHERS[name]}")`)
}

const browsers = read('scripts/play-in-browser.mjs').match(/^const BROWSERS = \{(.*)\}$/m)?.[1] ?? ''
const known = [...browsers.matchAll(/(\w+):/g)].map(([, name]) => name)
if (known.length === 0) problems.push('scripts/play-in-browser.mjs has no `const BROWSERS = {…}` in one line any more')
for (const name of known) {
  // The whole play: with "keys" or "finger" behind it, half of it is left out.
  need(
    lines.some((line) => new RegExp(`play-in-browser\\.mjs ${name}\\s*$`).test(line)),
    `the play in ${name}`,
  )
}
for (const name of [...known, 'gjs']) need(runs('scripts/line-in-browser.mjs', name), `finding each other in ${name}`)
for (const names of ['chrome', 'firefox gjs'])
  need(ci.includes(`scripts/look-on.mjs ${names}\n`), `looking on with ${names}`)
for (const names of ['chrome chrome', 'firefox gjs'])
  need(ci.includes(`scripts/play-along.mjs ${names} --short\n`), `playing together with ${names}`)
need(runs('node scripts/bring-game.mjs'), 'a game that goes to another device')
for (const name of known)
  need(runs('node scripts/play-from-browser.mjs', name), `playing along without the app in ${name}`)
need(ci.includes('SLOWDOWN=4 node scripts/play-in-browser.mjs chrome finger'), 'the play on a slow phone')
need(ci.includes('node scripts/play-harvest.mjs short\n'), 'the beginning of the example game')
for (const how of ['short two', 'short two firefox'])
  need(ci.includes(`node scripts/play-harvest.mjs ${how}\n`), `the beginning of the example game for two (${how})`)
const night = read('.github/workflows/at-night.yml')
const hows = night.match(/^ +how: \[(.*)\]$/m)?.[1].split(', ') ?? []
if (!/run: node scripts\/play-harvest\.mjs \$\{\{ matrix\.how \}\}$/m.test(night) || !hows.includes('chrome'))
  problems.push('The whole of games/harvest is not played in at-night.yml')
if (!/run: node scripts\/play-along\.mjs chrome chrome --stroll \d+$/m.test(night))
  problems.push('Nobody buys and strolls together in at-night.yml')
if (!hows.some((how) => how.startsWith('two '))) problems.push('Nobody plays games/harvest for two in at-night.yml')
if (!/^ +node scripts\/harvest-over-line\.mjs --browser --seed \S+$/m.test(night))
  problems.push('The whole of games/harvest is not played over a real line, with a browser, in at-night.yml')
need(ci.includes('node scripts/smoke-open-map.mjs'), 'opening a map')
need(
  runs('gjsify foreach build -v -t --exclude @pixelrpg/maker-gjs') &&
    runs('gjsify workspace @pixelrpg/maker-gjs build'),
  'the build of every package, the maker in a job of its own,',
)

/** Only main keeps the downloaded packages, and only once a week: no check hangs on it. */
const KEEPS_PACKAGES = "${{ github.ref == 'refs/heads/main' && steps.packages.outputs.cache-hit != 'true' }}"
lines.forEach((line, at) => {
  if (/continue-on-error|\|\|\s*true\s*$/.test(line)) problems.push(`"${line.trim()}" lets a step be red in silence`)
  const condition = line.match(/^\s*(?:- )?if: (.*)$/)?.[1]
  const isKeeping = condition === KEEPS_PACKAGES && /uses: actions\/cache\/(save|restore)@/.test(lines[at + 1])
  if (condition && !isKeeping && !/^(failure\(\)|\$\{\{ !cancelled\(\) \}\})$/.test(condition))
    problems.push(`"if: ${condition}" can leave a step out`)
})

/** Saving only warns when it kept nothing, so a look at the same key follows each. */
for (const [, key] of ci.matchAll(/uses: actions\/cache\/save@\S+\n\s+with:\n\s+path: .*\n\s+key: (.*)\n/g)) {
  const look = `key: ${key}\n          lookup-only: true\n          fail-on-cache-miss: true\n`
  if (!ci.includes(look)) problems.push(`Nobody looks whether the cache "${key}" was kept`)
}

const barrels = ci.indexOf('gjsify foreach check:barrels')
const writers = ['gjsify foreach check -v', 'gjsify foreach build -v'].map((command) => ci.indexOf(command))
if (writers.some((at) => at >= 0 && at < barrels))
  problems.push('The barrels are looked at after a step that writes them, so none is ever stale')

if (problems.length > 0) {
  for (const problem of problems) console.error(`✗ ${problem}`)
  process.exit(1)
}
console.log(
  `✓ CI runs the suites of ${packagesWithSpecs().length} packages, ${guards.length} guards and ${known.length} browsers`,
)
