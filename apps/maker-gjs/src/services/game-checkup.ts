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
import { tasksNeverDone } from './tasks-never-done.ts'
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
  return {
    users,
    languages: languageRows(data, maps),
    neverDone: tasksNeverDone(users),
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

/** The Checkup of a loaded game. The Game page and the assistant both read this one. */
export function checkupOf(
  resource: Resource,
  { users, languages, neverDone, flags, items, routines, sounds }: GameLists,
  { walked, hardToRead }: SlowAnswers,
): CheckupRow[] {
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
  return buildGameCheckup({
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
    heroCannotFight: heroCannotFight(data),
    heroWithoutSwing: heroWithoutSwing({ ...users, project: data }),
    othersCannotFight: othersWhoCannotFight(data),
    oldBridges: oldBridges(resource.spriteSets, maps, starterOf).length > 0,
    halfEnemies: halfEnemies(data, maps),
    silentThings: silentThings(data, maps),
    withoutWords: withoutWords(data, maps),
    emptyLines: emptyLines(data, maps),
    neverLifted: neverLifted(data, maps),
    goldInVain: goldInVain(users),
    askForGoldInVain: askForGoldInVain(users),
    seenAtTheStart: seenAtTheStart(data, maps),
    systemsOff: systemsOffButUsed({ ...users, spriteSets: resource.spriteSets }),
    unseenEnemies: unseenEnemies(data).length,
    unseenPeople: unseenPeople(data).length,
    lostTaskRefs: lostTaskRefs(data, maps),
    tasksNeverDone: neverDone,
    groundHoles: [...resource.maps].map(([mapId, map]) => ({ mapId, count: countGroundHoles(map) })),
    languages,
    startsTooMany: startsTooMany(data, maps),
    withoutStops: walkersWithoutStops(data, maps),
    selfTeleports: selfTeleports(data, maps),
    neverHappens: neverHappens(users),
    neverTheirTurn: neverTheirTurn(users),
    itemsNobodyGives: itemsNobodyGives(users),
    tooFewKeys: tooFewKeys(users),
    askForNobody: askForNobody(users),
    askForAbsent: askForAbsent(users),
    askForTooMany: askForTooMany(users),
    askForGoneTasks: askForGoneTasks(users),
    askForGoneAnswers: askForGoneAnswers(users),
    flagsNeverSet: flagsNeverSet(users),
    needGoneThings: needGoneThings(users),
    unfinished: unfinishedThings(users),
    left: leftToDo({ project: data, maps, items, sounds: sounds.own, routines, flags }),
    isMeantSo: (left) => isMeantSo(data.properties, left),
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
