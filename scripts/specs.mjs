/**
 * Which specs there are, and which process runs which of them. Nobody writes a
 * list: a spec that lies in `src` runs, and its name says where.
 *
 * - `foo.spec.ts`: under GJS and Node, so nothing it needs may lead to GTK
 * - `foo.gjs.spec.ts` and `foo.probe.spec.ts`: under GJS, where there is a screen
 * - `foo.gl.probe.spec.ts`: the same, on a screen with GL, for a map in a window
 *
 * A package takes minutes in one process, so its specs are spread over parts
 * that run side by side. `test-times.json` has the seconds of the long ones
 * (`keep-test-times.mjs` writes it). Any other goes by its name, so a new spec
 * moves nobody else.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
/** Kind → path of a spec → its seconds on a runner of usual speed. */
export const TIMES = JSON.parse(readFileSync(join(ROOT, 'scripts/test-times.json'), 'utf8'))

/** Seconds on GitHub's runner that one part should take: a third of its limit at most, and Node is done last. */
const SECONDS_OF_A_PART = { gjs: 75, node: 20, display: 90 }
/** For a spec without a time of its own: most take a few milliseconds. */
const SECONDS_OF_A_SPEC = { gjs: 0.05, node: 0.02, display: 0.5 }
/** One with a map in a window takes long from its first day. */
const SECONDS_OF_A_GL_SPEC = 12

/** Whether a spec needs a screen, by its name. */
export const needsScreen = (spec) => /\.(gjs|probe|gl)\./.test(spec)
/** Whether that screen has to have GL. */
export const needsGl = (spec) => /\.gl\./.test(spec)
/** What a part is called whose screen has GL. */
export const isGlPart = (part) => part.startsWith('gl')

/** Every spec of the package in `dir`, as a path from there. */
export function specsIn(dir) {
  const src = join(dir, 'src')
  if (!existsSync(src)) return []
  return readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.spec.ts'))
    .map((path) => `src/${path.replaceAll('\\', '/')}`)
    .sort()
}

/** The specs of a package for `kind`: `gjs` and `node` without a screen, or `display`. */
export const specsFor = (dir, kind) => specsIn(dir).filter((spec) => needsScreen(spec) === (kind === 'display'))

/** Every package that has specs for `kind`: `packages/engine` and so on, from the root. */
export function packagesWithSpecs(kind = 'gjs') {
  return ['packages', 'apps'].flatMap((group) =>
    readdirSync(join(ROOT, group))
      .map((name) => `${group}/${name}`)
      .filter((folder) => specsFor(join(ROOT, folder), kind).length > 0),
  )
}

/** The spec somebody means, by its path from here or from the root, or by its name: its package and its path there. */
export function findSpec(word) {
  const folders = new Set([...packagesWithSpecs('gjs'), ...packagesWithSpecs('display')])
  const all = [...folders].flatMap((folder) => specsIn(join(ROOT, folder)).map((spec) => ({ folder, spec })))
  const paths = [relative(ROOT, resolve(word)), word]
  const nameOf = ({ spec }) => spec.slice(spec.lastIndexOf('/') + 1)
  const exact = all.filter(({ folder, spec }) => paths.includes(`${folder}/${spec}`))
  const named = all.filter((one) => nameOf(one) === word || nameOf(one).split('.')[0] === word)
  const found = exact.length > 0 ? exact : named
  if (found.length === 0) throw new Error(`No spec is called ${word}.`)
  if (found.length > 1)
    throw new Error(`${word} may be one of these:\n${found.map((one) => `  ${one.folder}/${one.spec}`).join('\n')}`)
  return found[0]
}

/** Some number that is always the same for a name. */
const numberOf = (name) => [...name].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7)

/** Opens a window of the app, which GJS keeps for good with the game in it: some do so twenty times. */
const opensWindows = (spec) => /\.probe\.spec\.[^.]+$/.test(spec)

/**
 * Spreads `specs` over so many parts that none takes long. What is long comes late in its part: it leaves most
 * behind, and whoever follows would be slowed down. All that open windows come after all that do not, for one that
 * loads a game again and again takes twice as long behind them: each time JavaScript cleans up, it goes through
 * every window there was.
 */
function spread(specs, kind, timeOf) {
  const short = specs.filter((spec) => !timeOf(spec))
  const long = specs.filter(timeOf).sort((a, b) => timeOf(b) - timeOf(a))
  const all = long.reduce((sum, spec) => sum + timeOf(spec), short.length * SECONDS_OF_A_SPEC[kind])
  const parts = Array.from({ length: Math.ceil(all / SECONDS_OF_A_PART[kind]) }, () => ({
    seconds: 0,
    short: [],
    long: [],
  }))
  for (const spec of short) {
    const part = parts[numberOf(spec) % parts.length]
    part.short.push(spec)
    part.seconds += SECONDS_OF_A_SPEC[kind]
  }
  for (const spec of long) {
    const part = parts.reduce((least, one) => (one.seconds < least.seconds ? one : least))
    part.long.unshift(spec)
    part.seconds += timeOf(spec)
  }
  return parts
    .map(({ short, long, seconds }) => ({ all: [...short, ...long], seconds }))
    .map(({ all, seconds }) => ({
      specs: [...all.filter((spec) => !opensWindows(spec)), ...all.filter(opensWindows)],
      seconds,
    }))
    .filter((part) => part.specs.length > 0)
}

/** The parts of a package for `kind`, the longest first, or the last one runs on alone; each with its specs in their order. */
export function timedPartsFor(dir, kind) {
  const folder = relative(ROOT, dir).replaceAll('\\', '/')
  const timeOf = (spec) => TIMES[kind]?.[`${folder}/${spec}`] ?? (needsGl(spec) ? SECONDS_OF_A_GL_SPEC : undefined)
  const specs = specsFor(dir, kind)
  const named = (some, prefix) =>
    spread(some, kind, timeOf).map((part, index) => ({ ...part, name: `${prefix}${index + 1}` }))
  const parts = [
    ...named(
      specs.filter((spec) => !needsGl(spec)),
      '',
    ),
    ...named(specs.filter(needsGl), 'gl'),
  ]
  return parts.sort((a, b) => b.seconds - a.seconds)
}

/** @returns {Map<string, string[]>} {@link timedPartsFor} by name, without the seconds. */
export const partsFor = (dir, kind) => new Map(timedPartsFor(dir, kind).map(({ name, specs }) => [name, specs]))

/** What a package has to have before its specs: itself, or the packages it stands on. */
function firstImports(dir) {
  const file = join(dir, 'package.json')
  const { name, dependencies } = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  const has = (one) => name === one || Boolean(dependencies?.[one])
  // `window` has to be there before the body of excalibur runs, and only the very first import is early enough.
  if (has('@pixelrpg/engine')) return ['@pixelrpg/engine/node-test-globals', '@pixelrpg/engine/needs-test-home']
  return has('@pixelrpg/drawing') ? ['@pixelrpg/drawing/needs-test-home'] : []
}

/** Without one, nothing of a spec can be run, and the bundler says nothing. */
export const hasDefaultExport = (source) => /^export (default |\{[^}]*\bas default\b)/m.test(source)

/**
 * Writes the entry that runs `parts` (see {@link partsFor}) to `file`, a path from the package in `dir`.
 * Which part runs, says `PIXELRPG_TEST_PART`; without it, all of them.
 */
export function writeEntry(dir, file, kind, parts) {
  const at = dirname(join(dir, file))
  const from = (path) => {
    const way = relative(at, path).replaceAll('\\', '/')
    return way.startsWith('.') ? way : `./${way}`
  }
  const specs = [...new Set([...parts.values()].flat())]
  for (const spec of specs) {
    if (!hasDefaultExport(readFileSync(join(dir, spec), 'utf8')))
      throw new Error(`${join(dir, spec)} has no default export, so none of its tests would run`)
  }
  const label = (spec) => relative(ROOT, join(dir, spec)).replaceAll('\\', '/')
  const lines = [
    ...firstImports(dir).map((path) => `import '${path}'`),
    `import { runPart } from '${from(join(ROOT, 'scripts/run-part.mjs'))}'`,
    ...(kind === 'display' ? [`import { noteScreen } from '${from(join(ROOT, 'scripts/tidy-screen.mjs'))}'`] : []),
    ...specs.map((spec, index) => `import spec${index} from '${from(join(dir, spec))}'`),
    `runPart('${kind}', {`,
    ...[...parts].flatMap(([name, own]) => [
      `  '${name}': [`,
      ...own.map((spec) => `    ['${label(spec)}', spec${specs.indexOf(spec)}],`),
      '  ],',
    ]),
    kind === 'display' ? '}, noteScreen)' : '})',
  ]
  mkdirSync(at, { recursive: true })
  writeFileSync(join(dir, file), `${lines.join('\n')}\n`)
  return file
}

/** Writes the entry of a package for `kind`, with all its parts or these, and answers with its path from there and the parts. */
export function entryFor(dir, kind, parts = partsFor(dir, kind)) {
  if (parts.size === 0) throw new Error(`no spec for ${kind} in ${basename(dir)}`)
  return { entry: writeEntry(dir, `dist/test-entry/${kind}.mts`, kind, parts), parts }
}

/** What `run-part.mjs` says of each spec once it is done: path → what came out. */
export function specsSaid(lines) {
  const said = new Map()
  for (const line of lines) {
    const found = line.match(/spec (\w+) (\S+\.spec\.ts): (\d+) tests, (\d+) failed, (\d+) ignored, (\d+) ms$/)
    if (!found) continue
    const [, kind, path, tests, failed, ignored, ms] = found
    said.set(path, { kind, path, tests: +tests, failed: +failed, ignored: +ignored, ms: +ms, line: found[0] })
  }
  return said
}

/** Those of `specs` that a run was asked for and that never said they are done. */
export function notRun(dir, specs, lines) {
  const said = specsSaid(lines)
  return specs.map((spec) => relative(ROOT, join(dir, spec)).replaceAll('\\', '/')).filter((path) => !said.has(path))
}
