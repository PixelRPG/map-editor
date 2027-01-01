#!/usr/bin/env node
/**
 * Writes `scripts/test-times.json`, by which the specs are spread over the parts
 * (`specs.mjs`), from what a whole run of CI says of each spec:
 *
 *     gh run view <run> --log | node scripts/keep-test-times.mjs
 *
 * Do it when a part comes near its time limit: CI warns then. Only what takes
 * two seconds or more is kept, the rest goes by its name. A spec that is
 * renamed or new simply has no time until somebody does this again.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { packagesWithSpecs, specsFor, specsSaid } from './specs.mjs'

const LONG_MS = 2000
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const KINDS = ['gjs', 'node', 'display']

const lines = readFileSync(0, 'utf8').split('\n')
const times = {}
const missing = []
for (const kind of KINDS) {
  const said = [...specsSaid(lines.filter((line) => line.includes(`spec ${kind} `))).values()]
  const wanted = packagesWithSpecs(kind).flatMap((folder) =>
    specsFor(join(ROOT, folder), kind).map((spec) => `${folder}/${spec}`),
  )
  if (said.length < wanted.length / 2) missing.push(`${kind}: ${said.length} of ${wanted.length} specs`)
  const long = said.filter(({ path, ms }) => ms >= LONG_MS && wanted.includes(path))
  long.sort((a, b) => a.path.localeCompare(b.path, 'en'))
  times[kind] = Object.fromEntries(long.map(({ path, ms }) => [path, Math.round(ms / 1000)]))
}
if (missing.length > 0) {
  console.error(`✗ That is no whole run, so nothing is written. Heard of\n  ${missing.join('\n  ')}`)
  process.exit(1)
}
writeFileSync(join(ROOT, 'scripts/test-times.json'), `${JSON.stringify(times, null, 2)}\n`)
for (const kind of KINDS) console.log(`${kind}: ${Object.keys(times[kind]).length} specs of two seconds or more`)
