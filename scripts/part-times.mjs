/**
 * Says when a part, or a spec in it, grows towards its time limit, whatever the machine. Runners of
 * GitHub differ by a factor of two, so a share of the limit says more about the
 * runner than about the part. How fast this one is, the specs say that have a kept time.
 */

/** On a runner of usual speed. The slowest so far takes half as long again, which is 250 s of the 300. */
const SECONDS_A_PART_MAY_TAKE = 165
/** The same for a spec: each `describe` in it has 120 s, and most have only one. */
const SECONDS_A_SPEC_MAY_TAKE = 80
/** Their `describe` says a longer limit of its own. */
const WITH_A_LIMIT_OF_THEIR_OWN = [
  ...['draw-picture', 'large-text-de', 'large-text-en', 'phone-on-its-side-de', 'phone-on-its-side-en'],
].map((name) => `/${name}.probe.spec.ts`)
/** And for a test, which has 30 s: runners that took twice as long as usual have been seen. */
const SECONDS_A_TEST_MAY_TAKE = 12
/** In the text of a spec: a limit of its own, of 40 s or more. */
const OWN_LIMIT = /\b([4-9]\d|\d{3})_000\b/
/** Less than this over what was kept is no reason for a part that is too long. */
const WORTH_SAYING = 3

/** How long this machine takes for what has a kept time: 1 is usual, 1.5 half as long again; `null` when too little ran. */
export function paceOf(specs, kept) {
  const known = specs.filter(({ path }) => kept[path])
  const sum = (secondsOf) => known.reduce((all, one) => all + secondsOf(one), 0)
  const usual = sum(({ path }) => kept[path])
  return usual >= SECONDS_A_PART_MAY_TAKE ? sum(({ ms }) => ms / 1000) / usual : null
}

/**
 * Those of `parts` that would take too long on a runner of usual speed, each with the
 * lines that `test-times.json` lacks or has wrong.
 *
 * @param {{ name: string, seconds: number, specs: { path: string, ms: number }[] }[]} parts
 * @param {Record<string, number>} kept seconds by the path of a spec
 */
export function grownParts(parts, kept) {
  const pace = paceOf(
    parts.flatMap(({ specs }) => specs),
    kept,
  )
  if (pace === null) return []
  return parts
    .map(({ name, seconds, specs }) => ({
      name,
      seconds: Math.round(seconds / pace),
      lines: specs
        .map(({ path, ms }) => ({ path, now: Math.round(ms / 1000 / pace), kept: kept[path] ?? 0 }))
        .filter((one) => one.now - one.kept >= WORTH_SAYING)
        .sort((a, b) => b.now - b.kept - (a.now - a.kept))
        .map((one) => `    "${one.path}": ${one.now},`),
    }))
    .filter(({ seconds }) => seconds > SECONDS_A_PART_MAY_TAKE)
}

/**
 * The specs of `parts` whose `describe` would run into its limit on a slow runner, with their seconds on a usual one.
 *
 * @param {{ name: string, specs: { path: string, ms: number }[] }[]} parts
 * @param {Record<string, number>} kept seconds by the path of a spec
 */
export function longSpecs(parts, kept) {
  const pace = paceOf(
    parts.flatMap(({ specs }) => specs),
    kept,
  )
  if (pace === null) return []
  return parts
    .flatMap(({ name, specs }) => specs.map(({ path, ms }) => ({ name, path, seconds: Math.round(ms / 1000 / pace) })))
    .filter(
      ({ path, seconds }) =>
        seconds > SECONDS_A_SPEC_MAY_TAKE && !WITH_A_LIMIT_OF_THEIR_OWN.some((end) => path.endsWith(end)),
    )
}

/**
 * The `tests` that would run into the usual limit on a slow runner, the longest first, with their seconds on a usual one.
 *
 * @param {{ name: string, path: string, ms: number }[]} tests
 * @param {number | null} pace from `paceOf`
 * @param {(path: string) => string} textOf a spec, which says whether its tests may take longer
 */
export function slowTests(tests, pace, textOf) {
  return tests
    .map(({ name, path, ms }) => ({ name, path, seconds: Math.round(ms / 1000 / (pace ?? 1)) }))
    .filter(({ path, seconds }) => seconds > SECONDS_A_TEST_MAY_TAKE && !OWN_LIMIT.test(textOf(path)))
    .sort((a, b) => b.seconds - a.seconds)
}

/** What a person reads of one of them. */
export const longWords = ({ path, seconds }) =>
  `✖ ${path} takes ${seconds} s on a runner of usual speed, and ${SECONDS_A_SPEC_MAY_TAKE} s are allowed: on a slow one its describe would run out of time. Make it two specs, or see what ran before it in this part: what that left behind slows it down.`

/** What a person reads of a part. */
export const grownWords = ({ seconds, lines }) => [
  `✖ It takes ${seconds} s on a runner of usual speed, and ${SECONDS_A_PART_MAY_TAKE} s are allowed: a slow runner would end it at its time limit.`,
  ...(lines.length > 0
    ? [
        '  Put these under "display" in scripts/test-times.json, in place of the lines that are there, and the parts are spread anew:',
        ...lines,
      ]
    : [
        '  Every spec takes what scripts/test-times.json says: make one shorter, or the parts smaller (scripts/specs.mjs).',
      ]),
]
