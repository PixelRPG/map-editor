/** Reads what `@gjsify/unit` prints, for the runners that keep it in a file. Lines come without colours. */

const TAIL_LINES = 60
const DETAIL_LINES = 6

/**
 * Each failed test with the start of its message, then the recap; whatever a
 * part said last if it never got to a recap.
 */
export function failureLines(lines) {
  // `gjsify test` echoes its command line, which is thousands of characters.
  const said = lines.filter((line) => !line.startsWith('$ '))
  const recap = said.findLastIndex((line) => /^✖ .*failed tests?$/.test(line))
  if (recap < 0) return said.slice(-TAIL_LINES)
  const details = said.flatMap((line, at) => (/^\s+[❌⏱] /.test(line) ? said.slice(at, at + DETAIL_LINES) : []))
  return [...details.slice(0, TAIL_LINES), ...said.slice(recap)]
}

/** How many tests passed; 0 when any failed or the run never got to its end. */
export function passedTests(lines) {
  return Number(lines.join('\n').match(/✔ (?:\[[^\]]*\] )?(\d+) tests? passed/)?.[1] ?? 0)
}

/**
 * What to say of a run that was ended by its time limit, or `null` for any
 * other: how far it got, so that nobody looks for a fault in the code.
 */
export function outOfTime(lines) {
  const said = lines.join('\n')
  const limit = said.match(/^⏱ Timeout: "entire test run" exceeded (\d+)ms$/m)
  if (!limit) return null
  const done = (mark) => said.match(new RegExp(`^ +${mark} .*\\([\\d.]+m?s\\)$`, 'gm'))?.length ?? 0
  const [passed, failed] = [done('✔'), done('❌')]
  return `ran out of time after ${Number(limit[1]) / 1000} s, ${passed + failed} tests done, ${failed} of them failed`
}

/** The tests that left themselves out: their names, and how many the run counted. */
export function ignoredTests(lines) {
  const names = lines.flatMap((line) => line.match(/^\s*- (.+) \(skipped(?:: .*)?\)$/)?.[1] ?? [])
  const count = Number(lines.join('\n').match(/· (\d+) ignored/)?.[1] ?? 0)
  return { names, count }
}
