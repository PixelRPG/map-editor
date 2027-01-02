/** What the entry of a test bundle calls (`specs.mjs` writes it): runs the specs of one part, each with its name. */
import { getTestCounters, it, print, run } from '@gjsify/unit'
import { emptyHome } from './tidy-home.mjs'

/** Runs one spec and says what came out. The runners read that line, and a spec without one is red. */
const told = (kind, path, suite, note) => async () => {
  const putBack = note()
  const before = getTestCounters()
  // Not `performance`: in GJS that begins anew with every canvas.
  const start = Date.now()
  await suite()
  putBack()
  emptyHome()
  const since = (key) => getTestCounters()[key] - before[key]
  const isEmpty = since('tests') + since('ignored') === 0
  // Many need a canvas and go home at once on Node; GJS, where each of them runs too, has to have its tests.
  if (isEmpty && kind === 'node') await it.skip(`${path}: all of it needs GJS`)
  else if (isEmpty) {
    await it(`${path} has a test`, () => {
      throw new Error('It ran none and left none out, so nobody would notice when it checks nothing.')
    })
  }
  const failed = since('failed') + since('failedOutsideTests')
  print(
    `spec ${kind} ${path}: ${since('tests')} tests, ${failed} failed, ${since('ignored')} ignored, ${Date.now() - start} ms`,
  )
}

/**
 * @param {Record<string, [path: string, suite: () => Promise<void>][]>} parts
 * @param {() => () => void} note what has to be as before for the next spec, and how to put it back
 */
export function runPart(kind, parts, note = () => () => {}) {
  const part = process.env.PIXELRPG_TEST_PART
  if (part && !Object.hasOwn(parts, part)) throw new Error(`no test part "${part}"`)
  const specs = part ? parts[part] : Object.values(parts).flat()
  run(Object.fromEntries(specs.map(([path, suite]) => [path, told(kind, path, suite, note)])))
}
