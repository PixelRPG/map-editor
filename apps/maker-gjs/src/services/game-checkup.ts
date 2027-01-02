import {
  countGroundHoles,
  effectiveLanguages,
  findArrivals,
  type GameProjectData,
  hasTextIn,
  localeLabel,
  type MapData,
  missingTextCount,
  type SoundUsage,
  unreadEntriesOf,
  unreadNameOf,
} from '@pixelrpg/engine'

import { askForGoneAnswers } from './answers-asked-for.ts'
import { arrivalsInWalls } from './arrivals-in-walls.ts'
import { beyondTheEdge } from './beyond-the-edge.ts'
import { listCharacterViewModels } from './cast-controller-view-model.ts'
import { spriteSetLabel } from './figures.ts'
import { flagsNeverSet } from './flags-never-set.ts'
import { buildGameCheckup, type CheckupRow } from './game-checkup.model.ts'
import { buildFlagRows } from './game-flags.model.ts'
import { buildItemRows } from './game-items.model.ts'
import { buildRoutineRows } from './game-routines.model.ts'
import { buildGameSounds } from './game-sounds.model.ts'
import { askForGoldInVain, goldInVain } from './gold-in-vain.ts'
import { halfEnemies } from './half-enemies.ts'
import { heroCannotFight, heroWithoutSwing, othersWhoCannotFight } from './hero-kit.ts'
import { itemsNobodyGives } from './items-nobody-gives.ts'
import { leadBeyond } from './leads-beyond.ts'
import { isMeantSo, leftToDo } from './left-to-do.ts'
import { lostTaskRefs } from './lost-task-refs.ts'
import { neverHappens, neverTheirTurn } from './never-happens.ts'
import { neverLifted } from './never-lifted.ts'
import { oldBridges } from './old-bridges.ts'
import { askForAbsent, askForGoneTasks, askForNobody, askForTooMany } from './people-asked-for.ts'
import { GonePictures, picturesGone, tilesGone } from './pictures-gone.ts'
import { collectAtlasTeleports, type LoadedProject } from './project-loader.ts'
import { atOnce } from './reach/can-be-finished.ts'
import { endFinding } from './reach/end-finding.ts'
import { goneFinding } from './reach/gone-finding.ts'
import { severalFinding } from './reach/several-finding.ts'
import type { WalkAnswers } from './reach/walk-answers.ts'
import { seenAtTheStart } from './seen-at-the-start.ts'
import { selfTeleports } from './self-teleports.ts'
import { silentThings } from './silent-things.ts'
import { starterOf } from './starter-names.ts'
import { startsTooMany } from './starts-too-many.ts'
import { systemsOffButUsed } from './systems-off-but-used.ts'
import { type TaskNeverDone, tasksNeverDone } from './tasks-never-done.ts'
import { unseenEnemies, unseenPeople } from './thing-pictures.ts'
import { thingsGone } from './things-gone.ts'
import { needGoneThings } from './things-steps-need.ts'
import { tooFewKeys } from './too-few-keys.ts'
import { unfinishedThings } from './unfinished-things.ts'
import { unreadOnMaps } from './unread-on-maps.ts'
import { type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'
import { walkersWithoutStops } from './walkers-without-stops.ts'
import { walledIn } from './walled-in.ts'
import { emptyLines, withoutWords } from './without-words.ts'

type Resource = LoadedProject['resource']

export interface GameListsInput {
  /** Where each sound is played (`ProjectStore.soundUsages`). */
  readonly soundUsages: ReadonlyMap<string, readonly SoundUsage[]>
  /** The language the names of built-in sounds are in. */
  readonly locale: string
}

/** What the lists of the Game page show, and the Checkup reads as well: made once for both. */
export type GameLists = ReturnType<typeof gameLists>

export function gameLists(resource: Resource, { soundUsages, locale }: GameListsInput) {
  const { data } = resource
  const maps = loadedMapData(resource.maps.values())
  const users = { project: data, maps, characterIds: listCharacterViewModels(data).map(({ id }) => id) }
  let never: TaskNeverDone[] | null = null
  return {
    users,
    languages: languageRows(data, maps),
    /** Dear, and nothing on the page shows it before somebody opens a task or the Checkup. */
    neverDone: () => (never ??= tasksNeverDone(users)),
    flags: buildFlagRows(users),
    items: buildItemRows(users),
    routines: buildRoutineRows(users),
    sounds: buildGameSounds({
      ...users,
      usages: soundUsages,
      sheetName: (id) => spriteSetLabel(id, resource.spriteSets.get(id)?.data),
      locale,
    }),
  }
}

/** What takes longer than the rest, so whoever asks says when: the window in pieces, an assistant at once. */
export interface SlowAnswers {
  readonly walked: WalkAnswers
  /** The project's own text colours are hard to read on its windows. */
  readonly hardToRead: boolean
}

/** The Checkup of a loaded game, all of it at once. */
export const checkupOf = (...game: Parameters<typeof checkupInBits>): CheckupRow[] => atOnce(checkupInBits(...game))

/**
 * The Checkup of a loaded game. The Game page and the assistant both read this one. In a large game all of it takes
 * longer than a frame: `yield` hands over between the questions, the dear ones by themselves.
 */
export function* checkupInBits(
  resource: Resource,
  { users, languages, neverDone, flags, items, routines, sounds }: GameLists,
  { walked, hardToRead }: SlowAnswers,
): Generator<void, CheckupRow[]> {
  const { project: data, maps, characterIds } = users
  const doors = collectAtlasTeleports([...maps], data.entityLibrary ?? [])
  const ownerOf = usageOwnerLookup(users)
  const placedAt = (place: UsagePlace) => ({
    mapId: place.mapId ?? '',
    placementId: place.placementId ?? '',
    name: ownerOf(place).ownerName,
  })
  const missingPictures = resource.missingPictures()
  const gone = new GonePictures(sheetsOf(resource), new Set(missingPictures.map(({ spriteSetId }) => spriteSetId)))
  const places = {
    playerActorId: data.playerActorId ?? null,
    startMapId: data.startup?.initialMapId ?? null,
    maps: maps.map(({ id, name, spriteSets }) => ({ id, name, spriteSetIds: spriteSets?.map((set) => set.id) })),
    doors,
    ways: findArrivals(data, maps).map(({ mapId, from }) => ({ from: from?.mapId ?? null, to: mapId })),
    arrivalsInWalls: arrivalsInWalls(doors, resource.maps),
    leadBeyond: leadBeyond(users),
    noEnd: endFinding(walked.end, users),
    start: walked.start,
    goneTooEarly: goneFinding(walked.gone, users),
    forSeveral: severalFinding(walked.several, users),
    beyondTheEdge: beyondTheEdge(users),
    outOfReach: walked.outOfReach.shutIn.map(placedAt),
    onWall: walked.outOfReach.onWall.map(placedAt),
    walledIn: walledIn(data, resource.maps.values()),
  }
  yield
  const missing = {
    characterIds,
    missingPictures,
    picturesGone: picturesGone(users, gone),
    tilesGone: tilesGone(maps, gone),
    thingsGone: thingsGone(data, maps),
    unreadOnSheets: resource.unreadOnSheets().map(({ spriteSetId, name, pieces, buildings }) => ({
      spriteSetId,
      pieces,
      buildings,
      name: spriteSetLabel(spriteSetId, resource.spriteSets.get(spriteSetId)?.data ?? { name }),
    })),
    missingMaps: resource.missingMaps(),
    unreadEntries: unreadEntriesOf(data).map(unreadNameOf),
    unreadOnMaps: unreadOnMaps(data, maps),
    hardToRead,
  }
  yield
  const people = {
    heroCannotFight: heroCannotFight(data),
    heroWithoutSwing: heroWithoutSwing({ ...users, project: data }),
    othersCannotFight: othersWhoCannotFight(data),
  }
  yield
  const things = {
    oldBridges: oldBridges(resource.spriteSets, maps, starterOf).length > 0,
    halfEnemies: halfEnemies(data, maps),
    silentThings: silentThings(data, maps),
    withoutWords: withoutWords(data, maps),
    emptyLines: emptyLines(data, maps),
    neverLifted: neverLifted(data, maps),
  }
  yield
  const gold = {
    goldInVain: goldInVain(users),
    askForGoldInVain: askForGoldInVain(users),
    seenAtTheStart: seenAtTheStart(data, maps),
  }
  yield
  const tasks = { tasksNeverDone: neverDone() }
  yield
  const unused = {
    systemsOff: systemsOffButUsed({ ...users, spriteSets: resource.spriteSets }),
    unseenEnemies: unseenEnemies(data).length,
    unseenPeople: unseenPeople(data).length,
    lostTaskRefs: lostTaskRefs(data, maps),
    groundHoles: [...resource.maps].map(([mapId, map]) => ({ mapId, count: countGroundHoles(map) })),
    languages,
    startsTooMany: startsTooMany(data, maps),
    withoutStops: walkersWithoutStops(data, maps),
    selfTeleports: selfTeleports(data, maps),
    neverHappens: neverHappens(users),
    neverTheirTurn: neverTheirTurn(users),
    itemsNobodyGives: itemsNobodyGives(users),
  }
  yield
  const keys = { tooFewKeys: tooFewKeys(users) }
  yield
  const asked = {
    askForNobody: askForNobody(users),
    askForAbsent: askForAbsent(users),
    askForTooMany: askForTooMany(users),
    askForGoneTasks: askForGoneTasks(users),
    askForGoneAnswers: askForGoneAnswers(users),
  }
  yield
  const left = {
    flagsNeverSet: flagsNeverSet(users),
    needGoneThings: needGoneThings(users),
    unfinished: unfinishedThings(users),
    left: leftToDo({ project: data, maps, items, sounds: sounds.own, routines, flags }),
  }
  yield
  return buildGameCheckup({
    ...{ ...places, ...missing, ...people, ...things, ...gold, ...tasks, ...unused, ...keys, ...asked, ...left },
    isMeantSo: (one) => isMeantSo(data.properties, one),
  })
}

/** Every sheet that is open, also one that only a map still names. */
function* sheetsOf({ maps, spriteSets }: Resource) {
  for (const map of maps.values())
    for (const [id, { data }] of map.getAllSpriteSetResources()) yield [id, data] as const
  for (const [id, { data }] of spriteSets) yield [id, data] as const
}

/**
 * The map data currently in memory. Placements in unloaded maps are not
 * counted by the Game-rules usage numbers — the alternative is parsing
 * every map file to draw one subtitle.
 */
function loadedMapData(maps: Iterable<{ mapData?: MapData | null }>): MapData[] {
  return [...maps].flatMap((m) => (m.mapData ? [m.mapData] : []))
}

/** One of the game's languages, with what is written in it. */
export interface LanguageRow {
  code: string
  /** The language's own name for itself. */
  label: string
  isDefault: boolean
  /** Authored texts with no wording in it yet (0 for the default). */
  missing: number
  /** Whether any text is written in it at all. */
  hasText: boolean
}

/** Default first, each with its missing-text count. */
function languageRows(data: GameProjectData, maps: readonly MapData[]): LanguageRow[] {
  const { default: fallback, others } = effectiveLanguages(data.languages)
  return [fallback, ...others].map((code) => ({
    code,
    label: localeLabel(code),
    isDefault: code === fallback,
    missing: missingTextCount(data, maps, code),
    hasText: hasTextIn(data, maps, code),
  }))
}
