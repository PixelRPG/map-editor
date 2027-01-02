/** Reads what `@gjsify/unit` prints, for the runners that keep it in a file. Lines come without colours. */
import { notRun, specsSaid } from './specs.mjs'
import { shareOfLimit } from './test-parts.mjs'

const TAIL_LINES = 60
const DETAIL_LINES = 6
/** Of a longer stack: where it fell over, with room for a circle, and who began it. */
const [INNER_FRAMES, OUTER_FRAMES] = [12, 6]
const isFrame = (line) => /@(file|resource):\/\/|^\s+at /.test(line)

/** The failure that begins at line `at`: its message, and both ends of its stack. */
function detailOf(said, at) {
  const next = said.findIndex((line, i) => i > at && (/^\s+[✔❌⏱-] /.test(line) || /^✖ /.test(line)))
  const block = said.slice(at, next < 0 ? undefined : next)
  const from = block.findIndex(isFrame)
  if (from < 0) return block.slice(0, DETAIL_LINES)
  const end = block.findIndex((line, i) => i > from && !isFrame(line))
  const frames = block.slice(from, end < 0 ? undefined : end)
  const left = frames.length - INNER_FRAMES - OUTER_FRAMES
  const shown =
    left <= 0 ? frames : [...frames.slice(0, INNER_FRAMES), `… ${left} more …`, ...frames.slice(-OUTER_FRAMES)]
  return [...block.slice(0, Math.min(from, DETAIL_LINES)), ...shown]
}

/** Where `crash-stack.c` tells of a crash: from its first line to behind its last. */
function crashIn(lines) {
  const from = lines.findIndex((line) => line.startsWith('── crash: '))
  if (from < 0) return { from: lines.length, to: lines.length }
  const end = lines.findIndex((line, at) => at > from && line.startsWith('── end of crash'))
  return { from, to: end < 0 ? lines.length : end + 1 }
}

/**
 * For a part whose process died of a signal: of which, in which of its `specs`,
 * and the stacks when it ran under `with-crash-stack.sh`. Nothing for any other.
 */
export function crashLines(dir, specs, lines) {
  const signal = lines.join('\n').match(/^(?:── crash: |gjs exited with signal )(SIG\w+)/m)?.[1]
  if (!signal) return []
  const { from, to } = crashIn(lines)
  // They run one after the other, so it is the first that did not say it is done.
  const [spec] = notRun(dir, specs, lines)
  const again = spec ? [`  again: node scripts/test-one.mjs ${spec} --times 20`] : []
  return [`✖ died of ${signal} ${spec ? `in ${spec}` : 'after its last spec'}`, ...lines.slice(from, to), ...again]
}

/**
 * Each failed test with the start of its message, then the recap; whatever a
 * part said last if it never got to a recap.
 */
export function failureLines(lines) {
  const crash = crashIn(lines)
  // `gjsify test` echoes its command line, which is thousands of characters.
  const said = lines.filter((line, at) => !line.startsWith('$ ') && (at < crash.from || at >= crash.to))
  const recap = said.findLastIndex((line) => /^✖ .*failed tests?$/.test(line))
  if (recap < 0) return said.slice(-TAIL_LINES)
  const details = said.flatMap((line, at) => (/^\s+[❌⏱] /.test(line) ? detailOf(said, at) : []))
  return [...details.slice(0, TAIL_LINES), ...said.slice(recap)]
}

/**
 * Takes the time of each test from when its line arrives: in GJS the clock that
 * `@gjsify/unit` prints begins anew with every canvas that is made.
 */
export class TestTimes {
  #last = Date.now()
  #rest = ''
  /** Each with the path of its spec, which is known once that is done. */
  all = []

  hear(text) {
    const lines = (this.#rest + text).split('\n')
    this.#rest = lines.pop()
    for (const line of lines) {
      for (const { path } of specsSaid([line]).values()) for (const one of this.all) one.path ??= path
      const name = line.match(/^ +[✔❌⏱] (.+?)(?: +\(-?[\d.]+m?s\))?$/)?.[1]
      if (!name) continue
      const now = Date.now()
      this.all.push({ name, ms: now - this.#last })
      this.#last = now
    }
  }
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

/**
 * What is wrong with the specs of a run, each by its name: those with a red
 * test, with the command that runs them alone, and after a run that says it is
 * `green` those nobody heard of.
 */
export function specProblems(dir, specs, lines, green) {
  const silent = green ? notRun(dir, specs, lines).map((path) => `✖ ${path} did not run, and nothing said why`) : []
  const red = [...specsSaid(lines).values()].filter(({ failed }) => failed > 0)
  return [...silent, ...red.map(({ kind, path }) => `  again: node scripts/test-one.mjs ${path} ${kind}`)]
}

/** In CI, every spec of these `results` with its time, for `keep-test-times.mjs`. */
export function tellTimes(results) {
  if (!process.env.CI) return
  console.log('::group::Every spec and its time')
  // One by one: under GJS and under Node a spec has the same name.
  for (const { lines = [] } of results) for (const { line } of specsSaid(lines).values()) console.log(line)
  console.log('::endgroup::')
}

/** The tests that left themselves out: their names, and how many the run counted. */
export function ignoredTests(lines) {
  const names = lines.flatMap((line) => line.match(/^\s*- (.+) \(skipped(?:: .*)?\)$/)?.[1] ?? [])
  const count = Number(lines.join('\n').match(/· (\d+) ignored/)?.[1] ?? 0)
  return { names, count }
}

/** Puts a line at the top of the run on GitHub; nothing elsewhere. */
function annotation(level, title, message) {
  if (!process.env.GITHUB_ACTIONS) return
  const escaped = (text) => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
  console.log(`::${level} title=${escaped(title).replaceAll(':', '%3A').replaceAll(',', '%2C')}::${escaped(message)}`)
}

/** A red part with its first failure. */
export function annotate(title, late, said) {
  const first = said.findIndex((line) => /^\s*[❌⏱✖] /.test(line))
  const message = late ?? said.slice(Math.max(first, 0), Math.max(first, 0) + DETAIL_LINES).join('\n')
  annotation('error', title, message)
}

/** Names the tests that a slow runner would end at their time limit; `slow` is what `slowTests` found. */
export function warnOfSlowTests(slow) {
  for (const { name, path, seconds } of slow) {
    const said = `${path} › ${name} takes ${seconds} s on a runner of usual speed, and a slow one may take twice as long: its time may run out there. Cut it in two.`
    console.log(`\n⚠ ${said}`)
    annotation('warning', 'A slow test', said)
  }
}

/** Names those of the green `parts` that come near their time limit. */
export function warnOfLimit(parts) {
  const near = parts.map(({ title, seconds }) => ({ title, ...shareOfLimit(seconds) })).filter((part) => part.isNear)
  if (near.length === 0) return
  console.log(
    '\n⚠ Near the time limit. Take the times of this run with scripts/keep-test-times.mjs, or make a spec shorter:',
  )
  for (const { title, said } of near) {
    console.log(`  ${title}: ${said}`)
    annotation('warning', title, `took ${said}: take the times anew (scripts/keep-test-times.mjs)`)
  }
}
