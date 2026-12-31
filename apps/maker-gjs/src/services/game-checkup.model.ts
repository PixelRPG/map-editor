/**
 * The Checkup group's model — "what stops this game from working",
 * REDESIGN.md § 4.5 step 2: the validator's output with a face.
 *
 * Pure, GTK-free and string-free on purpose. Two reasons:
 *
 * 1. The rows are derived from four independent sources (the hero, the
 *    start map, every door's target, every map's inbound doors) and the
 *    interesting cases are all absences — exactly the shape a fixture
 *    test can state and a running editor cannot.
 * 2. Every row carries a map or door NAME, so the sentence needs
 *    interpolation. The model emits a FACT and the widget formats it
 *    with `_()`, the same split `dormantComponentFacts` uses — a model
 *    that returned finished sentences would either hard-code English or
 *    pull gettext into a unit test.
 *
 * The checkup is derived read-only state: it syncs itself, because
 * everything it reads is already synced (§ 8 — no `Command`, no
 * `__project/*` op of its own).
 */

import { type EntityDefinition, isCharacterEntity, type UnreadPiece } from '@pixelrpg/engine'

import type { ArrivalInWall } from './arrivals-in-walls.ts'
import type { ItemNobodyGives } from './items-nobody-gives.ts'
import { LEFT_KINDS, type LeftKind, type LeftToDo } from './left-to-do.ts'
import type { LinkRow } from './link-row.ts'
import type { LostTaskRef } from './lost-task-refs.ts'
import { type MapWay, mapsApart } from './maps-apart.ts'
import type { GoldKeeper } from './gold-in-vain.ts'
import type { EarlyEnemy } from './seen-at-the-start.ts'
import type { HalfEnemies } from './half-enemies.ts'
import type { Lacking } from './mend-library.ts'
import type { EmptyLine } from './without-words.ts'
import { type SelfTeleport, selfTeleportRows } from './self-teleports.ts'
import type { NeverHappens } from './never-happens.ts'
import type { TooManyAskedFor } from './people-asked-for.ts'
import type { UnfinishedThing } from './unfinished-things.ts'
import type { UnreadOnMap } from './unread-on-maps.ts'
import type { UsageOwnerRow } from './usage-owner.model.ts'
import { type Walled, type WalledIn, walledInRows } from './walled-in.ts'
import type { SystemOffButUsed } from './systems-off-but-used.ts'
import type { TaskNeverDone } from './tasks-never-done.ts'
import type { TooFewKeys } from './too-few-keys.ts'
import type { StartTooMany } from './starts-too-many.ts'
import type { EndFact, EndFinding } from './reach/end-finding.ts'
import { endBeside, type StartAnswer, type StartFact, startRow, startToTell } from './reach/start-shut-in.ts'
import type { GoneFact } from './reach/gone-finding.ts'
import type { SeveralFact } from './reach/several-finding.ts'
import type { WalkerWithoutStops } from './walkers-without-stops.ts'

/** How a row reads: a blocker, a smell worth saying, the all-clear, or something to know that is no fault. */
export type CheckupSeverity = 'problem' | 'hint' | 'ready' | 'note'

/** Where one picture is in its set, counted from 1; the number is its place in the file, when it does not say where it begins. */
export type PiecePlace = { readonly column: number; readonly row: number } | { readonly number: number }

/**
 * One thing the checkup found. Discriminated so the widget's `switch`
 * is exhaustive and a new fact cannot be added without wording it.
 */
export type CheckupFact =
  /** Nothing is wrong — the single row a clean project shows. */
  | { readonly kind: 'ready' }
  /** No `playerActorId`. `characterCount` decides between "pick one" and "make one". */
  | { readonly kind: 'no-hero'; readonly characterCount: number }
  /** No `startup.initialMapId`. `mapCount` 0 means there is no map to pick either. */
  | { readonly kind: 'no-start-map'; readonly mapCount: number }
  /** A door whose target map is missing or unknown — `collectAtlasTeleports`' `to: null`. */
  | {
      readonly kind: 'door-goes-nowhere'
      readonly mapId: string
      readonly mapName: string
      readonly placementId: string
      /** The door's own label, or `''` when it carries none. */
      readonly doorLabel: string
    }
  /** More dangling doors than the group lists one by one. */
  | { readonly kind: 'more-doors'; readonly count: number }
  /** Cells of a map where nothing covers the ground. `others` maps have some, too. */
  | { readonly kind: 'ground-holes'; readonly mapName: string; readonly count: number; readonly others: number }
  /** Texts without words in one of the game's languages; `label` is the language's own name. */
  | { readonly kind: 'texts-missing'; readonly code: string; readonly label: string; readonly count: number }
  /** A door that puts the hero into a wall. `others` doors do that, too. */
  | {
      readonly kind: 'arrives-in-wall'
      readonly name: string
      readonly mapName: string
      readonly others: number
      /** The hero never gets out (`ArrivalInWall.isForEver`); else they can walk out. */
      readonly isForEver: boolean
    }
  /** Walls keep the hero from a gate or a door, or from getting through. `others` are like that, too. */
  | {
      readonly kind: 'walled-in'
      readonly walled: Walled
      readonly name: string
      readonly mapName: string
      readonly others: number
    }
  /** A map no door leads into — reachable only by being the start map. */
  | { readonly kind: 'map-unreachable'; readonly mapId: string; readonly mapName: string }
  /** A sprite set whose picture did not load; `file` is `''` when it is not a file. */
  | {
      readonly kind: 'picture-missing'
      readonly name: string
      readonly file: string
      /** The maps painted with it. */
      readonly mapNames: readonly string[]
    }
  /** Pictures of more than one tile that a sheet names wrongly, each by where it begins or by its number in the file. */
  | { readonly kind: 'pieces-unread'; readonly name: string; readonly places: readonly PiecePlace[] }
  /** A map whose file could not be read. */
  | { readonly kind: 'map-missing'; readonly name: string; readonly file: string }
  /** Entries of the project file this build cannot read; `names` of those that have one. */
  | { readonly kind: 'entries-unread'; readonly names: readonly string[]; readonly count: number }
  /** Parts of a map this build cannot read; `names` of those that have one. */
  | {
      readonly kind: 'map-parts-unread'
      readonly mapName: string
      readonly names: readonly string[]
      readonly count: number
    }
  /** A text colour the project chose cannot be read on its windows. */
  | { readonly kind: 'hard-to-read' }
  /** Fighting is on, and the hero has nothing to hit with. */
  | { readonly kind: 'hero-cannot-fight' }
  /** The same for the figure of a further player. */
  | { readonly kind: 'player-cannot-fight'; readonly player: number; readonly id: string; readonly name: string }
  /** The game is older than the bridges of its sheet (`oldBridges`). */
  | { readonly kind: 'old-bridges' }
  /** Enemies of the library that no blow ever beats. */
  | { readonly kind: 'half-enemy'; readonly name: string; readonly others: number }
  /** One that is such an enemy on its map only. */
  | { readonly kind: 'half-enemy-here'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Things of the library with words or actions nothing ever starts. */
  | { readonly kind: 'silent'; readonly name: string; readonly others: number }
  /** One that is like that on its map only. */
  | { readonly kind: 'silent-here'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Somebody has a place for words and none in it. `others` do, too. */
  | { readonly kind: 'without-words'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A line of what somebody says is still empty. So is one of `others`. */
  | { readonly kind: 'empty-line'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Something can be carried, but the button does something else there. `others` are like that, too. */
  | { readonly kind: 'never-lifted'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A shop or an inn wants gold in a game that has none. `others` do, too. */
  | { readonly kind: 'gold-in-vain'; readonly name: string; readonly mapName: string; readonly others: number }
  /** Water or walls on every tile around somebody who has something for the hero. `others` stand like that, too. */
  | { readonly kind: 'out-of-reach'; readonly name: string; readonly mapName: string; readonly others: number }
  /** An enemy comes for the hero as the game begins. `others` do, too. */
  | { readonly kind: 'seen-at-start'; readonly name: string; readonly mapName: string; readonly others: number }
  /** A game system is off, and `firstUser` and `others` more in the project use it. `label` is a msgid. */
  | {
      readonly kind: 'system-off'
      readonly systemId: string
      readonly label: string
      readonly firstUser: string
      readonly others: number
    }
  /** Enemies without a picture: a run does not show them. */
  | { readonly kind: 'enemy-unseen'; readonly count: number }
  | { readonly kind: 'person-unseen'; readonly count: number }
  /** A task asks about a flag, an item or a person that is gone; `refId` is `''` when none was picked yet. */
  | {
      readonly kind: 'task-lost-ref'
      readonly title: string
      readonly ref: LostTaskRef['kind']
      readonly refId: string
    }
  /** A task nothing in the game ever ticks off. */
  | { readonly kind: 'task-never-done'; readonly title: string; readonly itemNobodyGives?: string }
  /** A lock, a question or a state waits for an item nobody gives. `others` wait for one, too. */
  | {
      readonly kind: 'item-nobody-gives'
      readonly itemName: string
      readonly asker: UsageOwnerRow
      readonly others: number
    }
  /** `gates` of them each use up such an item, and there are only `count`. */
  | { readonly kind: 'too-few-keys'; readonly itemName: string; readonly count: number; readonly gates: number }
  /** Something in a thing is still to be chosen. `others` things have that, too. */
  | { readonly kind: 'unfinished'; readonly name: string; readonly others: number }
  /** A list or a state asks about somebody who is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-nobody'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list or a state waits for somebody who stands on no map. `others` do that, too. */
  | { readonly kind: 'asks-for-absent'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list or a state asks about a task that is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-gone-task'; readonly owner: UsageOwnerRow; readonly others: number }
  /** Something waits for coins in a game that has none. `others` do, too. */
  | { readonly kind: 'asks-for-gold'; readonly owner: UsageOwnerRow; readonly others: number }
  /** Something waits until `atLeast` play, and the game is for `players`. `others` wait for too many, too. */
  | {
      readonly kind: 'asks-for-too-many'
      readonly owner: UsageOwnerRow
      readonly atLeast: number
      readonly players: number
      readonly others: number
    }
  /** A list or a state asks about a question or an answer that is gone. `others` do that, too. */
  | { readonly kind: 'asks-for-gone-answer'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A step is about a thing that stands on no map any more. `others` have one, too. */
  | { readonly kind: 'needs-gone-thing'; readonly owner: UsageOwnerRow; readonly others: number }
  /** A list goes on behind a step that takes the hero away or ends the game. `others` have that, too. */
  | { readonly kind: 'never-happens'; readonly owner: NeverHappens['owner']; readonly others: number }
  /** Somebody on a map should walk a round, and has no stops to walk to. */
  | { readonly kind: 'no-stops'; readonly name: string; readonly mapName: string }
  /** A second start on a map: the hero begins at the first. */
  | { readonly kind: 'two-starts'; readonly mapName: string }
  /** A thing that starts by itself and sends the hero to its own map again. */
  | { readonly kind: 'round-and-round'; readonly name: string; readonly mapName: string; readonly certain: boolean }
  /** More of them than the group lists one by one. */
  | { readonly kind: 'more-no-stops'; readonly count: number }
  | { readonly kind: 'more-tasks-never-done'; readonly count: number }
  | { readonly kind: 'more-items-nobody-gives'; readonly count: number }
  | { readonly kind: 'more-too-few-keys'; readonly count: number }
  /** Nobody ever gets to the end of the game, or it has none yet. */
  | EndFact
  | StartFact
  | GoneFact
  | SeveralFact
  /** Maps that lead to each other, and nothing leads there from the start; `others` besides the one named. */
  | { readonly kind: 'maps-apart'; readonly mapName: string; readonly others: number }
  /** `count` of one kind that nobody uses yet, or of all that somebody put away as meant to be so. */
  | { readonly kind: 'left-to-do'; readonly what: LeftKind | 'meant-so'; readonly count: number }
  /** More unreachable maps than the group lists one by one. */
  | { readonly kind: 'more-unreachable'; readonly count: number }

/**
 * The `win.*` action a row activates. A string for an `s` action, a pair
 * for `focus-placement`'s `(ss)`, `null` for a parameterless one — and
 * the whole link is `null` for a row the Game page answers itself.
 */
export interface CheckupLink {
  readonly action: string
  readonly target: string | readonly [string, string] | null
  /** The row of that page to land on. */
  readonly row?: LinkRow
}

/** One row of the Checkup group. */
export interface CheckupRow {
  /**
   * Stable within one build of the model — the widget keys nothing on
   * it, but a test naming the row it means reads better than an index.
   */
  readonly id: string
  readonly fact: CheckupFact
  readonly severity: CheckupSeverity
  readonly link: CheckupLink | null
  /** Everybody it is about, where the words of the row name one and count the rest. */
  readonly places?: readonly UsageOwnerRow[]
  /** What it is about, each to be put away as meant to be so, or brought back. */
  readonly left?: readonly LeftToDo[]
}

/** One map, as much of it as the checkup reads. */
export interface CheckupMap {
  readonly id: string
  readonly name?: string
  /** The sprite sets it is painted with. */
  readonly spriteSetIds?: readonly string[]
}

/**
 * One door, in the shape `collectAtlasTeleports` emits: `to: null` is
 * the "goes nowhere" signal (a door with no `targetMapId`, or one
 * naming a map this project does not have).
 */
export interface CheckupDoor {
  readonly from: string
  readonly to: string | null
  readonly placementId: string
  readonly label?: string
  /** The map it names although that one is not open. */
  readonly wants?: string
}

/** What {@link buildGameCheckup} reads — narrow, so a test passes literals. */
export interface GameCheckupInput {
  /** `GameProjectData.playerActorId`. */
  readonly playerActorId?: string | null
  /** `GameProjectData.startup.initialMapId`. */
  readonly startMapId?: string | null
  /** Every LOADED map, in project order. */
  readonly maps?: Iterable<CheckupMap>
  /** Every door in those maps. */
  readonly doors?: Iterable<CheckupDoor>
  /** Every way from map to map, steps as well (`findArrivals`); by default the doors. */
  readonly ways?: readonly MapWay[]
  /** Doors that put the hero into a wall (`arrivalsInWalls`). */
  readonly arrivalsInWalls?: readonly ArrivalInWall[]
  /** That the game cannot be finished, and why, that it has no end yet, or a gate that never opens (`endFinding`). */
  readonly noEnd?: EndFinding | null
  /** What is wrong with the place where the game begins (`startShutIn`). */
  readonly start?: StartAnswer | null
  /** Who may be gone with something that is needed (`goneFinding`). */
  readonly goneTooEarly?: CheckupRow | null
  /** Gates one holds open for another, and what stops whoever plays alone (`severalFinding`). */
  readonly forSeveral?: readonly CheckupRow[]
  /** People with walls or water on every tile around them (`outOfReach`). */
  readonly outOfReach?: Lacking['placed']
  /** Gates and doors with walls in the hero's way (`walledIn`). */
  readonly walledIn?: readonly WalledIn[]
  /**
   * The ids of the project's characters. Given, a `playerActorId` that
   * resolves to none of them reads as "no hero" — which is what it is.
   */
  readonly characterIds?: Iterable<string>
  /** The sprite sets whose picture did not load (`GameProjectResource.missingPictures`). */
  readonly missingPictures?: Iterable<{ readonly spriteSetId: string; readonly name: string; readonly file: string }>
  /** The sheets that opened without some of their pictures (`GameProjectResource.sheetsWithUnreadPieces`). */
  readonly unreadPieces?: Iterable<{
    readonly spriteSetId: string
    readonly name: string
    readonly pieces: readonly Pick<UnreadPiece, 'index' | 'at'>[]
  }>
  /** The maps whose file could not be read (`GameProjectResource.missingMaps`). */
  readonly missingMaps?: Iterable<{ readonly mapId: string; readonly name: string; readonly file: string }>
  /** What each entry of the project file that does not read is called, `''` for one without a name. */
  readonly unreadEntries?: readonly string[]
  /** The same for each map that opened without a part of it (`unreadOnMaps`). */
  readonly unreadOnMaps?: readonly UnreadOnMap[]
  /** `true` when the project's own text colours are hard to read on its windows (`SkinCheck`). */
  readonly hardToRead?: boolean
  /** `true` when fighting is on for a hero who cannot hit (`heroCannotFight`). */
  readonly heroCannotFight?: boolean
  /** The further players of whom the same is true (`othersWhoCannotFight`). */
  readonly othersCannotFight?: readonly { readonly player: number; readonly id: string; readonly name: string }[]
  /** `true` when bridges of the starter's sheet are still walls here (`oldBridges`). */
  readonly oldBridges?: boolean
  /** Enemies nobody can beat (`halfEnemies`). */
  readonly halfEnemies?: HalfEnemies
  /** Who has something to say or do, and never gets to it (`silentThings`). */
  readonly silentThings?: Lacking
  /** Who stands on a map with a place for words and none in it (`withoutWords`). */
  readonly withoutWords?: Lacking['placed']
  /** Who has an empty line among what they say (`emptyLines`). */
  readonly emptyLines?: readonly EmptyLine[]
  /** What can be carried and never is (`neverLifted`). */
  readonly neverLifted?: Lacking['placed']
  /** Who wants gold nobody can get (`goldInVain`). */
  readonly goldInVain?: readonly GoldKeeper[]
  /** What waits for coins nobody can get (`askForGoldInVain`). */
  readonly askForGoldInVain?: readonly UsageOwnerRow[]
  /** Enemies that see the hero on the first tile of the game (`seenAtTheStart`). */
  readonly seenAtTheStart?: readonly EarlyEnemy[]
  /** What is switched off although the project uses it (`systemsOffButUsed`). */
  readonly systemsOff?: readonly SystemOffButUsed[]
  /** What tasks ask about in vain (`lostTaskRefs`). */
  readonly lostTaskRefs?: Iterable<LostTaskRef>
  /** Tasks nothing ever ticks off (`tasksNeverDone`). */
  readonly tasksNeverDone?: Iterable<TaskNeverDone>
  /** Items that are asked for and that nobody gives (`itemsNobodyGives`). */
  readonly itemsNobodyGives?: readonly ItemNobodyGives[]
  /** Items that more gates use up than there are (`tooFewKeys`). */
  readonly tooFewKeys?: readonly TooFewKeys[]
  /** Maps with a floor and cells that show none (`countGroundHoles`), most of them zero. */
  readonly groundHoles?: Iterable<{ readonly mapId: string; readonly count: number }>
  /** The game's languages, each with its count of missing texts. */
  readonly languages?: Iterable<{ readonly code: string; readonly label: string; readonly missing: number }>
  /** How many enemies have no picture (`unseenEnemies`). */
  readonly unseenEnemies?: number
  /** How many people have no picture (`unseenPeople`). */
  readonly unseenPeople?: number
  /** Who should walk a round and has no stops (`walkersWithoutStops`). */
  readonly withoutStops?: readonly WalkerWithoutStops[]
  /** Maps with a second start, which does nothing (`startsTooMany`). */
  readonly startsTooMany?: readonly StartTooMany[]
  /** Who sends the hero to the own map again and again (`selfTeleports`). */
  readonly selfTeleports?: Iterable<SelfTeleport>
  /** Whose list has a step nothing ever reaches (`neverHappens`). */
  readonly neverHappens?: readonly NeverHappens[]
  /** Lists and states that ask about somebody who is gone (`askForNobody`). */
  readonly askForNobody?: readonly UsageOwnerRow[]
  /** Lists and states that wait for somebody who stands on no map (`askForAbsent`). */
  readonly askForAbsent?: readonly UsageOwnerRow[]
  /** What waits for more to play than can (`askForTooMany`). */
  readonly askForTooMany?: TooManyAskedFor | null
  /** Lists and states that ask about a task that is gone (`askForGoneTasks`). */
  readonly askForGoneTasks?: readonly UsageOwnerRow[]
  /** Lists and states that ask about a question or an answer that is gone (`askForGoneAnswers`). */
  readonly askForGoneAnswers?: readonly UsageOwnerRow[]
  /** Whose steps are about a thing that is gone (`needGoneThings`). */
  readonly needGoneThings?: readonly UsageOwnerRow[]
  /** Everybody with something still to choose (`unfinishedThings`), and where each is edited. */
  readonly unfinished?: readonly UnfinishedThing[]
  /** What nobody uses yet (`leftToDo`), and which of it is meant to be so. */
  readonly left?: readonly LeftToDo[]
  readonly isMeantSo?: (left: LeftToDo) => boolean
}

/**
 * How many rows of one repeating kind the group lists before collapsing
 * the rest into a single "and N more" row pointing at the World view,
 * where every dangling door is already drawn (§ 6.2). A project that
 * broke forty doors at once needs one sentence, not forty rows.
 */
export const CHECKUP_MAX_ROWS_PER_KIND = 5

interface Placed {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

/** Everything beyond the rows a kind has of its own, as one row that opens to all of them. */
function moreRow(
  kind: 'more-tasks-never-done' | 'more-items-nobody-gives' | 'more-too-few-keys',
  severity: CheckupSeverity,
  all: readonly UsageOwnerRow[],
): CheckupRow[] {
  const places = all.slice(CHECKUP_MAX_ROWS_PER_KIND)
  return places.length > 0 ? [{ id: kind, fact: { kind, count: places.length }, severity, link: null, places }] : []
}

const ifSeveral = (places: readonly UsageOwnerRow[]): Pick<CheckupRow, 'places'> =>
  places.length > 1 ? { places } : {}

const asPlace = ({ name, mapName = null, link }: UnfinishedThing): UsageOwnerRow => ({
  ownerKind: 'thing',
  ownerName: name,
  mapName,
  link,
})

const START: LinkRow = { kind: 'start' }
const WORDS: LinkRow = { kind: 'words' }

/** `row`: what the finding is about on the page of each. */
const leadingTo = (place: UsageOwnerRow, row: LinkRow): UsageOwnerRow => ({
  ...place,
  link: place.link && { ...place.link, row },
})

const inLibrary = (entity: Lacking['library'][number]): UsageOwnerRow =>
  asPlace({
    name: entity.name,
    link: {
      action: isCharacterEntity(entity as EntityDefinition) ? 'win.open-character' : 'win.open-object',
      target: entity.id,
    },
  })

const aMap = (name: string, link: CheckupLink): UsageOwnerRow => ({
  ownerKind: 'map',
  ownerName: name,
  mapName: null,
  link,
})

/**
 * Build the Checkup rows for a project: problems first, then hints, and
 * a single `ready` row when there is neither.
 *
 * Order within the problems is fixed — hero, start map, what did not open,
 * doors, pictures, text colours — so the group does not reshuffle while someone works through it.
 */
export function buildGameCheckup(input: GameCheckupInput = {}): CheckupRow[] {
  const maps = [...(input.maps ?? [])]
  const doors = [...(input.doors ?? [])]
  const names = new Map(maps.map((map) => [map.id, map.name?.trim() || map.id]))

  const mapNameOf = (mapId: string): string => names.get(mapId) ?? mapId
  const onMap = ({ mapId, placementId, name }: Placed): UsageOwnerRow => ({
    ownerKind: 'thing',
    ownerName: name,
    mapName: mapNameOf(mapId),
    link: { action: 'win.focus-placement', target: [mapId, placementId] },
  })

  const problems: CheckupRow[] = []
  const hints: CheckupRow[] = []

  const hero = resolveHero(input)
  if (!hero.set) {
    problems.push({
      id: 'no-hero',
      fact: { kind: 'no-hero', characterCount: hero.characterCount },
      severity: 'problem',
      // Both wordings end in the same place: the Characters gallery is
      // where a hero is either picked or made.
      link: { action: 'win.library-chip', target: 'characters' },
    })
  }

  const missingMaps = [...(input.missingMaps ?? [])]
  // Choosing another map would not help: the right one is back when its file is.
  const isMissing = (id: string | null | undefined) => missingMaps.some(({ mapId }) => mapId === id)

  if (!input.startMapId || !(names.has(input.startMapId) || isMissing(input.startMapId))) {
    problems.push({
      id: 'no-start-map',
      fact: { kind: 'no-start-map', mapCount: maps.length },
      severity: 'problem',
      // With no map at all the fix is to make one; otherwise the Start
      // group right below answers it, so the row has no action of its
      // own and the page opens its own picker.
      link: maps.length === 0 ? { action: 'win.new-map', target: null } : null,
    })
  }

  // It says more than the rows about the same gate, item or map, so those stay out below.
  const start = startToTell(input.start, [...(input.walledIn ?? []), ...(input.outOfReach ?? [])])
  const noEnd = endBeside(start, input.noEnd)
  if (start) {
    const row = startRow(start, (id) => names.get(id) ?? id)
    ;(row.severity === 'problem' ? problems : hints).push(row)
  }
  if (noEnd?.row?.severity === 'problem') problems.push(noEnd.row)
  if (noEnd?.shut) hints.push(noEnd.shut)
  if (input.goneTooEarly) hints.push(input.goneTooEarly)
  for (const row of input.forSeveral ?? []) (row.severity === 'problem' ? problems : hints).push(row)

  for (const { mapId, name, file } of missingMaps) {
    problems.push({
      id: `map-missing:${mapId}`,
      fact: { kind: 'map-missing', name, file },
      severity: 'problem',
      link: null,
    })
  }

  for (const { mapId, names } of input.unreadOnMaps ?? []) {
    const named = [...new Set(names.filter((name) => name !== ''))]
    problems.push({
      id: `map-parts-unread:${mapId}`,
      fact: { kind: 'map-parts-unread', mapName: mapNameOf(mapId), names: named, count: names.length },
      severity: 'problem',
      link: null,
    })
  }

  const unread = input.unreadEntries ?? []
  if (unread.length > 0) {
    const fact = { kind: 'entries-unread', names: unread.filter((name) => name !== ''), count: unread.length } as const
    problems.push({ id: 'entries-unread', fact, severity: 'problem', link: null })
  }

  const dangling = doors.filter((door) => door.to === null && !isMissing(door.wants))
  for (const door of dangling.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    problems.push({
      id: `door-goes-nowhere:${door.from}:${door.placementId}`,
      fact: {
        kind: 'door-goes-nowhere',
        mapId: door.from,
        mapName: names.get(door.from) ?? door.from,
        placementId: door.placementId,
        doorLabel: door.label?.trim() ?? '',
      },
      severity: 'problem',
      link: { action: 'win.focus-placement', target: [door.from, door.placementId] },
    })
  }
  if (dangling.length > CHECKUP_MAX_ROWS_PER_KIND) {
    problems.push({
      id: 'more-doors',
      fact: { kind: 'more-doors', count: dangling.length - CHECKUP_MAX_ROWS_PER_KIND },
      severity: 'problem',
      link: null,
      // `ownerName` stays empty for a door without a name: the words for it are the widget's.
      places: dangling
        .slice(CHECKUP_MAX_ROWS_PER_KIND)
        .map(({ from, placementId, label }) => onMap({ mapId: from, placementId, name: label?.trim() ?? '' })),
    })
  }

  for (const isForEver of [true, false]) {
    const inWalls = (input.arrivalsInWalls ?? []).filter((door) => door.isForEver === isForEver)
    if (inWalls.length === 0) continue
    const [{ mapId, placementId, name }] = inWalls
    const mapName = names.get(mapId) ?? mapId
    ;(isForEver ? problems : hints).push({
      id: isForEver ? 'arrives-in-wall' : 'arrives-in-wall-for-now',
      fact: { kind: 'arrives-in-wall', name, mapName, others: inWalls.length - 1, isForEver },
      severity: isForEver ? 'problem' : 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId] },
      ...ifSeveral(inWalls.map(onMap)),
    })
  }

  const walled = input.walledIn?.filter(
    ({ mapId, placementId }) => mapId !== noEnd?.place?.mapId || placementId !== noEnd.place.placementId,
  )
  for (const row of walledInRows(walled, names)) (row.severity === 'problem' ? problems : hints).push(row)

  for (const { spriteSetId, name, file } of input.missingPictures ?? []) {
    const mapNames = maps
      .filter((map) => map.spriteSetIds?.includes(spriteSetId))
      .map((map) => names.get(map.id) ?? map.id)
    problems.push({
      id: `picture-missing:${spriteSetId}`,
      fact: { kind: 'picture-missing', name, file, mapNames },
      severity: 'problem',
      link: null,
    })
  }

  for (const { spriteSetId, name, pieces } of input.unreadPieces ?? []) {
    const places = pieces.map(({ index, at }) => (at ? { column: at.col + 1, row: at.row + 1 } : { number: index + 1 }))
    problems.push({
      id: `pieces-unread:${spriteSetId}`,
      fact: { kind: 'pieces-unread', name, places },
      severity: 'problem',
      link: { action: 'win.open-tileset', target: spriteSetId },
    })
  }

  if (input.hardToRead) {
    problems.push({ id: 'hard-to-read', fact: { kind: 'hard-to-read' }, severity: 'problem', link: null })
  }

  const { library: silent = [], placed: silentHere = [] } = input.silentThings ?? {}
  if (silent.length > 0) {
    const fact = { kind: 'silent', name: silent[0].name, others: silent.length - 1 } as const
    problems.push({
      id: 'silent',
      fact,
      severity: 'problem',
      link: null,
      ...ifSeveral(silent.map((one) => leadingTo(inLibrary(one), START))),
    })
  }
  if (silentHere.length > 0) {
    const [{ mapId, placementId, name }, ...others] = silentHere
    const fact = { kind: 'silent-here', name, mapName: names.get(mapId) ?? mapId, others: others.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId], row: START } as const
    problems.push({
      id: 'silent-here',
      fact,
      severity: 'problem',
      link,
      ...ifSeveral(silentHere.map((one) => leadingTo(onMap(one), START))),
    })
  }

  if (input.heroCannotFight) {
    // A hint: the game runs, and a hero who only runs away can be meant.
    hints.push({ id: 'hero-cannot-fight', fact: { kind: 'hero-cannot-fight' }, severity: 'hint', link: null })
  }
  for (const one of input.othersCannotFight ?? []) {
    const fact = { kind: 'player-cannot-fight', ...one } as const
    hints.push({ id: `player-cannot-fight:${one.id}`, fact, severity: 'hint', link: null })
  }

  if (input.oldBridges) {
    hints.push({ id: 'old-bridges', fact: { kind: 'old-bridges' }, severity: 'hint', link: null })
  }

  // Hints as well: somebody nobody can beat can be meant.
  const { library: unbeaten = [], placed = [] } = input.halfEnemies ?? {}
  if (unbeaten.length > 0) {
    const fact = { kind: 'half-enemy', name: unbeaten[0].name, others: unbeaten.length - 1 } as const
    hints.push({ id: 'half-enemy', fact, severity: 'hint', link: null, ...ifSeveral(unbeaten.map(inLibrary)) })
  }
  if (placed.length > 0) {
    const [{ mapId, placementId, name }, ...others] = placed
    const fact = { kind: 'half-enemy-here', name, mapName: names.get(mapId) ?? mapId, others: others.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId] } as const
    hints.push({ id: 'half-enemy-here', fact, severity: 'hint', link, ...ifSeveral(placed.map(onMap)) })
  }

  const [shutIn, ...othersShutIn] = input.outOfReach ?? []
  if (shutIn) {
    const { mapId, placementId, name } = shutIn
    const fact = { kind: 'out-of-reach', name, mapName: mapNameOf(mapId), others: othersShutIn.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId] } as const
    hints.push({ id: 'out-of-reach', fact, severity: 'hint', link, ...ifSeveral((input.outOfReach ?? []).map(onMap)) })
  }

  const [mute, ...otherMutes] = input.withoutWords ?? []
  if (mute) {
    const { mapId, placementId, name } = mute
    const fact = { kind: 'without-words', name, mapName: mapNameOf(mapId), others: otherMutes.length } as const
    hints.push({
      id: 'without-words',
      fact,
      severity: 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId], row: WORDS },
      ...ifSeveral((input.withoutWords ?? []).map((one) => leadingTo(onMap(one), WORDS))),
    })
  }

  const [blank, ...otherBlanks] = input.emptyLines ?? []
  if (blank) {
    const { mapId, placementId, name, row } = blank
    const fact = { kind: 'empty-line', name, mapName: mapNameOf(mapId), others: otherBlanks.length } as const
    hints.push({
      id: 'empty-line',
      fact,
      severity: 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId], row },
      ...ifSeveral((input.emptyLines ?? []).map((one) => leadingTo(onMap(one), one.row))),
    })
  }

  const [stuck, ...otherStuck] = input.neverLifted ?? []
  if (stuck) {
    const { mapId, placementId, name } = stuck
    const fact = { kind: 'never-lifted', name, mapName: mapNameOf(mapId), others: otherStuck.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId] } as const
    hints.push({ id: 'never-lifted', fact, severity: 'hint', link, ...ifSeveral((input.neverLifted ?? []).map(onMap)) })
  }

  const [keeper, ...otherKeepers] = input.goldInVain ?? []
  if (keeper) {
    const { mapId, placementId, name } = keeper
    const mapName = names.get(mapId) ?? mapId
    const fact = { kind: 'gold-in-vain', name, mapName, others: otherKeepers.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId] } as const
    hints.push({ id: 'gold-in-vain', fact, severity: 'hint', link, ...ifSeveral((input.goldInVain ?? []).map(onMap)) })
  }

  const [poor, ...otherPoor] = input.askForGoldInVain ?? []
  if (poor) {
    hints.push({
      id: 'asks-for-gold',
      fact: { kind: 'asks-for-gold', owner: poor, others: otherPoor.length },
      severity: 'hint',
      link: poor.link,
      ...ifSeveral(input.askForGoldInVain ?? []),
    })
  }

  const [early, ...otherEarly] = input.seenAtTheStart ?? []
  if (early) {
    const { mapId, placementId, name } = early
    const mapName = names.get(mapId) ?? mapId
    const fact = { kind: 'seen-at-start', name, mapName, others: otherEarly.length } as const
    const link = { action: 'win.focus-placement', target: [mapId, placementId] } as const
    hints.push({
      id: 'seen-at-start',
      fact,
      severity: 'hint',
      link,
      ...ifSeveral((input.seenAtTheStart ?? []).map(onMap)),
    })
  }

  // A hint: the game runs, and somebody can try it out without fighting. But
  // never "Ready to play": the key only the guard has is out of reach then.
  for (const { link, users, ...off } of input.systemsOff ?? []) {
    const fact = { kind: 'system-off', ...off } as const
    hints.push({ id: `system-off:${off.systemId}`, fact, severity: 'hint', link, ...ifSeveral(users) })
  }

  if (input.unseenEnemies) {
    const fact = { kind: 'enemy-unseen', count: input.unseenEnemies } as const
    problems.push({ id: 'enemy-unseen', fact, severity: 'problem', link: null })
  }

  if (input.unseenPeople) {
    const fact = { kind: 'person-unseen', count: input.unseenPeople } as const
    problems.push({ id: 'person-unseen', fact, severity: 'problem', link: null })
  }

  for (const { taskId, title, kind, refId } of input.lostTaskRefs ?? []) {
    problems.push({
      id: `task-lost-ref:${taskId}:${kind}:${refId}`,
      fact: { kind: 'task-lost-ref', title, ref: kind, refId },
      severity: 'problem',
      link: { action: 'win.edit-task', target: taskId },
    })
  }

  const neverDone = [...(input.tasksNeverDone ?? [])]
  for (const { taskId, title, itemNobodyGives } of neverDone.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    problems.push({
      id: `task-never-done:${taskId}`,
      fact: { kind: 'task-never-done', title, ...(itemNobodyGives && { itemNobodyGives }) },
      severity: 'problem',
      link: { action: 'win.edit-task', target: taskId },
    })
  }

  const taskPlaces = neverDone.map(
    ({ taskId, title }): UsageOwnerRow => ({
      ownerKind: 'task',
      ownerName: title,
      mapName: null,
      link: { action: 'win.edit-task', target: taskId },
    }),
  )
  problems.push(...moreRow('more-tasks-never-done', 'problem', taskPlaces))

  for (const row of selfTeleportRows(input.selfTeleports, names)) {
    ;(row.severity === 'problem' ? problems : hints).push(row)
  }

  const [unfinished, ...others] = input.unfinished ?? []
  if (unfinished) {
    const fact = { kind: 'unfinished', name: unfinished.name, others: others.length } as const
    hints.push({
      id: 'unfinished',
      fact,
      severity: 'hint',
      link: unfinished.link,
      ...ifSeveral((input.unfinished ?? []).map(asPlace)),
    })
  }

  // A hint: what waits for it need not be on the way to the end.
  const ungiven = (input.itemsNobodyGives ?? []).filter(({ itemName }) => itemName !== noEnd?.itemName)
  for (const { itemName, askers } of ungiven.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    const [asker, ...others] = askers
    hints.push({
      id: `item-nobody-gives:${itemName}`,
      fact: { kind: 'item-nobody-gives', itemName, asker, others: others.length },
      severity: 'hint',
      link: asker.link,
      ...ifSeveral(askers),
    })
  }

  // By the item, where it is asked for first: that is what one looks for.
  const byItem = (itemName: string, { mapName, link }: UsageOwnerRow): UsageOwnerRow => ({
    ownerKind: 'thing',
    ownerName: itemName,
    mapName,
    link,
  })
  const ungivenPlaces = ungiven.map(({ itemName, askers }) => byItem(itemName, askers[0]))
  hints.push(...moreRow('more-items-nobody-gives', 'hint', ungivenPlaces))

  // A hint: that only one of two gates can be opened can be meant.
  const tooFewKeys = input.tooFewKeys ?? []
  for (const { itemName, count, gates } of tooFewKeys.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    hints.push({
      id: `too-few-keys:${itemName}`,
      fact: { kind: 'too-few-keys', itemName, count, gates: gates.length },
      severity: 'hint',
      link: gates[0].link,
      ...ifSeveral(gates),
    })
  }

  const tooFewPlaces = tooFewKeys.map(({ itemName, gates }) => byItem(itemName, gates[0]))
  hints.push(...moreRow('more-too-few-keys', 'hint', tooFewPlaces))

  const [asker, ...otherAskers] = input.askForNobody ?? []
  if (asker) {
    const fact = { kind: 'asks-for-nobody', owner: asker, others: otherAskers.length } as const
    hints.push({
      id: 'asks-for-nobody',
      fact,
      severity: 'hint',
      link: asker.link,
      ...ifSeveral(input.askForNobody ?? []),
    })
  }

  const [waiter, ...otherWaiters] = input.askForAbsent ?? []
  if (waiter) {
    const fact = { kind: 'asks-for-absent', owner: waiter, others: otherWaiters.length } as const
    hints.push({
      id: 'asks-for-absent',
      fact,
      severity: 'hint',
      link: waiter.link,
      ...ifSeveral(input.askForAbsent ?? []),
    })
  }

  if (input.askForTooMany) {
    const { owners, atLeast, players } = input.askForTooMany
    const [owner, ...others] = owners
    hints.push({
      id: 'asks-for-too-many',
      fact: { kind: 'asks-for-too-many', owner, atLeast, players, others: others.length },
      severity: 'hint',
      link: owner.link,
      ...ifSeveral(owners),
    })
  }

  const [curious, ...otherCurious] = input.askForGoneTasks ?? []
  if (curious) {
    const fact = { kind: 'asks-for-gone-task', owner: curious, others: otherCurious.length } as const
    hints.push({
      id: 'asks-for-gone-task',
      fact,
      severity: 'hint',
      link: curious.link,
      ...ifSeveral(input.askForGoneTasks ?? []),
    })
  }

  const [listener, ...otherListeners] = input.askForGoneAnswers ?? []
  if (listener) {
    const fact = { kind: 'asks-for-gone-answer', owner: listener, others: otherListeners.length } as const
    hints.push({
      id: 'asks-for-gone-answer',
      fact,
      severity: 'hint',
      link: listener.link,
      ...ifSeveral(input.askForGoneAnswers ?? []),
    })
  }

  const [needy, ...otherNeedy] = input.needGoneThings ?? []
  if (needy) {
    const fact = { kind: 'needs-gone-thing', owner: needy, others: otherNeedy.length } as const
    hints.push({
      id: 'needs-gone-thing',
      fact,
      severity: 'hint',
      link: needy.link,
      ...ifSeveral(input.needGoneThings ?? []),
    })
  }

  const [cutOff, ...othersCutOff] = input.neverHappens ?? []
  if (cutOff) {
    const fact = { kind: 'never-happens', owner: cutOff.owner, others: othersCutOff.length } as const
    hints.push({
      id: 'never-happens',
      fact,
      severity: 'hint',
      link: cutOff.link,
      ...ifSeveral((input.neverHappens ?? []).map(({ owner, mapName = null, link }) => ({ ...owner, mapName, link }))),
    })
  }

  // A hint: the game runs, only not from where the second one stands.
  for (const { mapId, placementId } of input.startsTooMany ?? []) {
    hints.push({
      id: `two-starts:${mapId}`,
      fact: { kind: 'two-starts', mapName: names.get(mapId) ?? mapId },
      severity: 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId] },
    })
  }

  // A hint: they stand there, and nothing is broken.
  const withoutStops = input.withoutStops ?? []
  for (const { mapId, placementId, name } of withoutStops.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    hints.push({
      id: `no-stops:${mapId}:${placementId}`,
      fact: { kind: 'no-stops', name, mapName: names.get(mapId) ?? mapId },
      severity: 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId] },
    })
  }
  if (withoutStops.length > CHECKUP_MAX_ROWS_PER_KIND) {
    const count = withoutStops.length - CHECKUP_MAX_ROWS_PER_KIND
    hints.push({
      id: 'more-no-stops',
      fact: { kind: 'more-no-stops', count },
      severity: 'hint',
      link: null,
      places: withoutStops.slice(CHECKUP_MAX_ROWS_PER_KIND).map(onMap),
    })
  }

  // A hint: a chasm can be meant.
  const allHoled = [...(input.groundHoles ?? [])].filter(({ count }) => count > 0)
  const [holed, ...othersHoled] = allHoled
  if (holed) {
    const { mapId, count } = holed
    hints.push({
      id: 'ground-holes',
      fact: { kind: 'ground-holes', mapName: names.get(mapId) ?? mapId, count, others: othersHoled.length },
      severity: 'hint',
      link: { action: 'win.open-scene-by-id', target: mapId },
      ...ifSeveral(
        allHoled.map((one) => aMap(mapNameOf(one.mapId), { action: 'win.open-scene-by-id', target: one.mapId })),
      ),
    })
  }

  // A hint: the words of another language show instead.
  for (const { code, label, missing: count } of input.languages ?? []) {
    if (count === 0) continue
    const fact = { kind: 'texts-missing', code, label, count } as const
    hints.push({ id: `texts-missing:${code}`, fact, severity: 'hint', link: null })
  }

  const ways = input.ways ?? doors.flatMap(({ from, to }) => (to === null ? [] : [{ from, to }]))
  const unreachable = unreachableMaps(maps, ways, input.startMapId ?? null).filter(({ id }) => id !== noEnd?.mapId)
  for (const map of unreachable.slice(0, CHECKUP_MAX_ROWS_PER_KIND)) {
    hints.push({
      id: `map-unreachable:${map.id}`,
      fact: { kind: 'map-unreachable', mapId: map.id, mapName: names.get(map.id) ?? map.id },
      severity: 'hint',
      // Not the map itself: "nothing leads here" is a fact about the
      // other maps, and the World view is where that graph is visible.
      link: { action: 'win.show-in-world', target: map.id },
    })
  }
  if (unreachable.length > CHECKUP_MAX_ROWS_PER_KIND) {
    hints.push({
      id: 'more-unreachable',
      fact: { kind: 'more-unreachable', count: unreachable.length - CHECKUP_MAX_ROWS_PER_KIND },
      severity: 'hint',
      link: null,
      places: unreachable
        .slice(CHECKUP_MAX_ROWS_PER_KIND)
        .map(({ id }) => aMap(mapNameOf(id), { action: 'win.show-in-world', target: id })),
    })
  }

  // One row for a whole region: it lacks one door. A map that did not open may have it.
  const isCertain = !!input.startMapId && names.has(input.startMapId) && missingMaps.length === 0
  const mapIds = maps.map(({ id }) => id)
  for (const group of isCertain ? mapsApart(mapIds, ways, input.startMapId ?? '') : []) {
    // The end is there, and the row about it says the same.
    if (noEnd?.mapId !== undefined && group.includes(noEnd.mapId)) continue
    const link = (id: string) => ({ action: 'win.show-in-world', target: id })
    hints.push({
      id: `maps-apart:${group[0]}`,
      fact: { kind: 'maps-apart', mapName: mapNameOf(group[0]), others: group.length - 1 },
      severity: 'hint',
      link: link(group[0]),
      ...ifSeveral(group.map((id) => aMap(mapNameOf(id), link(id)))),
    })
  }

  // Below the rest, and never in the way of "Ready to play".
  const notes = [...(noEnd?.row?.severity === 'note' ? [noEnd.row] : []), ...leftRows(input)]
  if (problems.length === 0 && hints.length === 0) {
    return [{ id: 'ready', fact: { kind: 'ready' }, severity: 'ready', link: null }, ...notes]
  }
  return [...problems, ...hints, ...notes]
}

/** One row for each kind that is left, and one for all that was put away. */
function leftRows({ left = [], isMeantSo = () => false }: GameCheckupInput): CheckupRow[] {
  const rowOf = (what: LeftKind | 'meant-so', those: readonly LeftToDo[]): CheckupRow[] => {
    const fact = { kind: 'left-to-do', what, count: those.length } as const
    return those.length > 0 ? [{ id: `left:${what}`, fact, severity: 'note', link: null, left: those }] : []
  }
  const open = left.filter((one) => !isMeantSo(one))
  return [
    ...LEFT_KINDS.flatMap((kind) =>
      rowOf(
        kind,
        open.filter((one) => one.kind === kind),
      ),
    ),
    ...rowOf('meant-so', left.filter(isMeantSo)),
  ]
}

/** Whether a hero is set at all, and how many characters there are to choose from. */
function resolveHero(input: GameCheckupInput): { set: boolean; characterCount: number } {
  const ids = input.characterIds ? [...input.characterIds] : null
  const playerActorId = input.playerActorId ?? null
  // Without a character list the id is taken at its word: the store
  // clears `playerActorId` when the hero is deleted, so a dangling one
  // only happens to hand-edited project files.
  const set = playerActorId !== null && playerActorId !== '' && (ids === null || ids.includes(playerActorId))
  return { set, characterCount: ids?.length ?? 0 }
}

/**
 * Maps nothing leads into, in project order. The start map is excluded —
 * the hero arrives there without walking through anything, which is the
 * whole point of a start map.
 */
function unreachableMaps(
  maps: readonly CheckupMap[],
  ways: readonly MapWay[],
  startMapId: string | null,
): CheckupMap[] {
  // A door from a map to ITSELF (a staircase between two floors) does
  // not count: it is no way in from anywhere else. The check is the
  // spec's literal wording — "no door leads to X" — not transitive
  // reachability from the start map, which would report a whole
  // connected region for one missing door and name the wrong map. Such a
  // region has one row of its own (`mapsApart`).
  const reached = new Set(ways.flatMap(({ from, to }) => (to === from ? [] : [to])))
  return maps.filter((map) => map.id !== startMapId && !reached.has(map.id))
}
