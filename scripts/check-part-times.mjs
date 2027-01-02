#!/usr/bin/env node
/**
 * Guard for the guard: a part of the display tests that grows is red on a fast
 * machine as on a slow one, and one that has not grown is red on neither.
 *
 * `gl1` ran out of its 300 s with no test failed, after thirteen of sixteen runs
 * had warned that it was near. `part-times.mjs` goes by the kept times instead,
 * and would say nothing for ever if it read them wrong: no green run shows that.
 *
 * The same for a spec: `maps.gjs.spec.ts` ran into the 120 s of its `describe` on a runner of usual speed.
 *
 * And for a test: those of the way through all pages took half of their 30 s, and a runner at half speed made three red.
 *
 * Fails (exit 1) with what came out instead.
 */
import { deepStrictEqual } from 'node:assert'
import { grownParts, grownWords, longSpecs, longWords, slowTests } from './part-times.mjs'

const KEPT = { a: 80, b: 70, c: 20, d: 90 }
/** A run on a machine that takes `pace` times as long as usual; `more` are seconds by spec that are not as kept. */
const runAt = (pace, more = {}) => {
  const part = (name, ...paths) => {
    const specs = paths.map((path) => ({ path, ms: (more[path] ?? KEPT[path] ?? 0) * 1000 * pace }))
    return { name, specs, seconds: specs.reduce((sum, { ms }) => sum + ms / 1000, 0) }
  }
  return grownParts([part('1', 'a', 'b', 'new'), part('2', 'c', 'd')], KEPT)
}

for (const pace of [0.8, 1, 1.5]) {
  deepStrictEqual(runAt(pace), [], `a run as the times say, on a machine of pace ${pace}`)
  deepStrictEqual(runAt(pace, { new: 10 }), [], `a new spec for which there is room, at pace ${pace}`)
  deepStrictEqual(
    runAt(pace, { new: 30 }),
    [{ name: '1', seconds: 180, lines: ['    "new": 30,'] }],
    `a new spec that is too much for its part, at pace ${pace}`,
  )
}
deepStrictEqual(
  runAt(1.2, { a: 200 }).map(({ name }) => name),
  ['1'],
  'a spec that takes longer than its kept time',
)
deepStrictEqual(
  grownParts([{ name: '1', seconds: 200, specs: [{ path: 'new', ms: 200_000 }] }], KEPT),
  [],
  'one spec alone',
)

const LONG = { e: 79, 'w/large-text-de.probe.spec.ts': 90, f: 100 }
const longAt = (pace) => {
  const specs = Object.entries(LONG).map(([path, seconds]) => ({ path, ms: seconds * 1000 * pace }))
  return longSpecs([{ name: '1', specs }], LONG).map(({ path, seconds }) => [path, seconds])
}
for (const pace of [0.8, 1, 1.5]) {
  deepStrictEqual(longAt(pace), [['f', 100]], `a spec over its limit, and one with a limit of its own, at pace ${pace}`)
}
deepStrictEqual(longWords({ path: 'x', seconds: 100 }).includes('x takes 100 s'), true, 'it says which spec')

const TEXTS = { own: 'const LIMIT = 60_000', usual: 'setTimeout(go, 1_000)' }
for (const pace of [0.8, 1, 2]) {
  const tests = [
    ['short', 'usual', 9],
    ['long', 'usual', 14],
    ['longer', 'usual', 20],
    ['may take long', 'own', 25],
  ].map(([name, path, seconds]) => ({ name, path, ms: seconds * 1000 * pace }))
  deepStrictEqual(
    slowTests(tests, pace, (path) => TEXTS[path]).map(({ name, seconds }) => [name, seconds]),
    [
      ['longer', 20],
      ['long', 14],
    ],
    `the tests that take too much of their limit, at pace ${pace}`,
  )
}
deepStrictEqual(grownWords({ seconds: 180, lines: ['x'] }).at(-1), 'x', 'the line to add comes last')

console.log('✓ A part, a spec or a test that grows is named at every pace of the machine, and no other')
