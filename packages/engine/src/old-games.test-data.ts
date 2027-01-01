/**
 * Games as older versions of the app wrote them, for specs. How to add the
 * next one: `docs/concepts/old-games.md`.
 */
import june from '../../../fixtures/old-games/2026-06-08.json' with { type: 'json' }
import july from '../../../fixtures/old-games/2026-07-03.json' with { type: 'json' }
import november from '../../../fixtures/old-games/2026-11-22.json' with { type: 'json' }
import december23 from '../../../fixtures/old-games/2026-12-23.json' with { type: 'json' }
import december26 from '../../../fixtures/old-games/2026-12-26.json' with { type: 'json' }
import december31 from '../../../fixtures/old-games/2026-12-31.json' with { type: 'json' }

/** The files of a game by their path in its folder, `save.json` being a save of it. */
export type GameFiles = Record<string, unknown>

export interface OldGame {
  /** The day of the app that wrote it. */
  readonly day: string
  readonly files: GameFiles
  /**
   * What a save with today's app no longer has as it was, see
   * {@link changedPaths}. Only what we moved or renamed on purpose belongs here.
   */
  readonly moved: readonly string[]
}

const inBothMaps = (...paths: string[]) =>
  ['maps/blank-scene.json', 'maps/cave.json'].flatMap((map) => paths.map((path) => `${map} ${path}`))
const inLibrary = (...paths: string[]) => paths.map((path) => `game-project.json entityLibrary.${path}`)

/** Is `plane` now; `zIndex` never did anything. */
const TIER = inBothMaps('layers.tier', 'layers.zIndex')

/** A thing had a kind and fields of its own; now it has components. */
const KINDS = [
  'game-project.json characters',
  'game-project.json objectLibrary',
  ...inBothMaps(
    'objectPlacements.inline.kind',
    'objectPlacements.inline.properties',
    'objectPlacements.inline.sprite',
    'objectPlacements.inline.trigger',
  ),
  'maps/blank-scene.json objectPlacements.overrides.blocking',
  'maps/blank-scene.json objectPlacements.overrides.sprite',
]

/** Typed names are ids now; the entry in the project keeps the name. */
const TYPED = inLibrary('components.actions.flag', 'components.actions.itemId', 'components.itemId')

/** One time for all pictures of a movement; now each has its own. */
const MOVEMENTS = [
  'spritesets/scientist.json characterAnimations.durationMs',
  'spritesets/scientist.json characterAnimations.frames',
]

export const OLD_GAMES: readonly OldGame[] = [
  { day: '2026-06-08', files: june, moved: [...KINDS, ...TIER] },
  {
    day: '2026-07-03',
    files: july,
    // `dialogueId` named a text that nobody could write yet.
    moved: [...TYPED, ...inLibrary('components.dialogueId'), ...TIER, ...MOVEMENTS],
  },
  {
    day: '2026-11-22',
    files: november,
    moved: [...TYPED, ...inLibrary('components.actions.options.actions.flag', 'states.when.flag')],
  },
  { day: '2026-12-23', files: december23, moved: [] },
  { day: '2026-12-26', files: december26, moved: [] },
  // A cell and a thing name an animation of their sheet; since then a picture can move by itself.
  { day: '2026-12-31', files: december31, moved: [] },
]

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const idOf = (value: unknown): unknown => (isObject(value) ? value.id : undefined)

/**
 * Where `after` does not say what `before` said, as `file key.key`, each place
 * once. What is new in `after` is fine. Entries of a list are compared by
 * their ids, or by their place when they have none.
 */
export function changedPaths(before: GameFiles, after: GameFiles): string[] {
  const paths = new Set<string>()
  const compare = (old: unknown, now: unknown, file: string, path: string): void => {
    if (Array.isArray(old) && Array.isArray(now)) {
      old.forEach((entry, i) => {
        const id = idOf(entry)
        compare(entry, id === undefined ? now[i] : now.find((one) => idOf(one) === id), file, path)
      })
    } else if (isObject(old) && isObject(now) && Array.isArray(old) === Array.isArray(now)) {
      for (const key of Object.keys(old)) compare(old[key], now[key], file, path ? `${path}.${key}` : key)
    } else if (old !== now) paths.add(`${file} ${path}`.trim())
  }
  for (const [file, content] of Object.entries(before)) compare(content, after[file], file, '')
  return [...paths].sort()
}

/** Everything read over `fetch` comes from `files`, which may change meanwhile. Node's own reads no files. */
export async function withFiles<T>(files: GameFiles, run: () => Promise<T>): Promise<T> {
  const { fetch } = globalThis
  globalThis.fetch = (async (url: string) => {
    const path = Object.keys(files).find((file) => String(url).endsWith(file))
    return path ? new Response(JSON.stringify(files[path])) : new Response('', { status: 404 })
  }) as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = fetch
  }
}
