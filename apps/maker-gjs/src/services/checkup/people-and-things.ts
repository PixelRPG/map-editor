import type { HalfEnemies } from '../half-enemies.ts'
import type { LinkRow } from '../link-row.ts'
import type { Lacking } from '../mend-library.ts'
import type { NeverHappens } from '../never-happens.ts'
import type { EarlyEnemy } from '../seen-at-the-start.ts'
import type { UnfinishedThing } from '../unfinished-things.ts'
import type { UsageOwnerRow } from '../usage-owner.model.ts'
import type { WalkerWithoutStops } from '../walkers-without-stops.ts'
import type { EmptyLine } from '../without-words.ts'
import type { CheckupRow } from './row.ts'
import {
  CHECKUP_MAX_ROWS_PER_KIND,
  ifSeveral,
  inLibrary,
  leadingTo,
  moreRow,
  type MapNames,
  ownersRow,
  placedRow,
} from './rows.ts'

/** Who is there, and what is wrong with themselves or with what they do. */
export interface PeopleAndThingsInput {
  /** `true` when fighting is on for a hero who cannot hit (`heroCannotFight`). */
  readonly heroCannotFight?: boolean
  /** The hero who hits only with something in the hand, and nobody gives anything for it (`heroWithoutSwing`). */
  readonly heroWithoutSwing?: { readonly id: string } | null
  /** The further players of whom the same is true (`othersWhoCannotFight`). */
  readonly othersCannotFight?: readonly { readonly player: number; readonly id: string; readonly name: string }[]
  /** Enemies nobody can beat (`halfEnemies`). */
  readonly halfEnemies?: HalfEnemies
  /** Who has something to say or do, and never gets to it (`silentThings`). */
  readonly silentThings?: Lacking
  /** What stands beyond the edge of its map (`beyondTheEdge`). */
  readonly beyondTheEdge?: Lacking['placed']
  /** People, signs and chests with walls or water on every tile around them (`outOfReach`). */
  readonly outOfReach?: Lacking['placed']
  /** What the hero has to step on, and it lies on a wall or in water (`outOfReach`). */
  readonly onWall?: Lacking['placed']
  /** Who stands on a map with a place for words and none in it (`withoutWords`). */
  readonly withoutWords?: Lacking['placed']
  /** Who has an empty line among what they say (`emptyLines`). */
  readonly emptyLines?: readonly EmptyLine[]
  /** What can be carried and never is (`neverLifted`). */
  readonly neverLifted?: Lacking['placed']
  /** Enemies that see the hero on the first tile of the game (`seenAtTheStart`). */
  readonly seenAtTheStart?: readonly EarlyEnemy[]
  /** How many enemies have no picture (`unseenEnemies`). */
  readonly unseenEnemies?: number
  /** How many people have no picture (`unseenPeople`). */
  readonly unseenPeople?: number
  /** Whose picture is gone (`picturesGone`). */
  readonly picturesGone?: readonly UsageOwnerRow[]
  /** Who should walk a round and has no stops (`walkersWithoutStops`). */
  readonly withoutStops?: readonly WalkerWithoutStops[]
  /** Everybody with something still to choose (`unfinishedThings`), and where each is edited. */
  readonly unfinished?: readonly UnfinishedThing[]
  /** Whose steps are about a thing or a scene that is gone (`needGoneThings`). */
  readonly needGoneThings?: readonly UsageOwnerRow[]
  /** Whose list has a step nothing ever reaches (`neverHappens`). */
  readonly neverHappens?: readonly NeverHappens[]
  /** Whose list has an "if" that one further up always comes before (`neverTheirTurn`). */
  readonly neverTheirTurn?: readonly NeverHappens[]
}

const START: LinkRow = { kind: 'start' }
const WORDS: LinkRow = { kind: 'words' }

export function peopleAndThingsRows(input: PeopleAndThingsInput, names: MapNames): CheckupRow[] {
  const { withoutWords = [], emptyLines = [] } = input
  return [
    ...silentRows(input.silentThings, names),
    ...fightRows(input, names),
    ...unseenRows(input),
    ...ownersRow('picture-gone', input.picturesGone, 'problem'),
    ...placedRow('beyond-map', (input.beyondTheEdge ?? []).map(names.place), 'problem'),
    ...placedRow('out-of-reach', (input.outOfReach ?? []).map(names.place)),
    ...placedRow('on-wall', (input.onWall ?? []).map(names.place)),
    ...placedRow(
      'without-words',
      withoutWords.map((one) => leadingTo(names.place(one), WORDS)),
    ),
    ...placedRow(
      'empty-line',
      emptyLines.map((one) => leadingTo(names.place(one), one.row)),
    ),
    ...placedRow('never-lifted', (input.neverLifted ?? []).map(names.place)),
    ...placedRow('seen-at-start', (input.seenAtTheStart ?? []).map(names.place)),
    ...unfinishedRow(input.unfinished),
    ...ownersRow('needs-gone-thing', input.needGoneThings),
    ...neverHappensRow('never-happens', input.neverHappens),
    ...neverHappensRow('never-its-turn', input.neverTheirTurn),
    ...withoutStopsRows(input.withoutStops ?? [], names),
  ]
}

function silentRows({ library, placed }: Lacking = { library: [], placed: [] }, names: MapNames): CheckupRow[] {
  const rows: CheckupRow[] = []
  if (library.length > 0) {
    const fact = { kind: 'silent', name: library[0].name, others: library.length - 1 } as const
    const places = library.map((one) => leadingTo(inLibrary(one), START))
    rows.push({ id: 'silent', fact, severity: 'problem', link: null, ...ifSeveral(places) })
  }
  const here = placed.map((one) => leadingTo(names.place(one), START))
  return [...rows, ...placedRow('silent-here', here, 'problem')]
}

/** Hints: the game runs, and a hero who only runs away can be meant, or somebody nobody can beat. */
function fightRows(input: PeopleAndThingsInput, names: MapNames): CheckupRow[] {
  const rows: CheckupRow[] = []
  if (input.heroCannotFight) {
    rows.push({ id: 'hero-cannot-fight', fact: { kind: 'hero-cannot-fight' }, severity: 'hint', link: null })
  }
  if (input.heroWithoutSwing) {
    const link = { action: 'win.open-character', target: input.heroWithoutSwing.id }
    rows.push({ id: 'hero-holds-nothing', fact: { kind: 'hero-holds-nothing' }, severity: 'hint', link })
  }
  for (const one of input.othersCannotFight ?? []) {
    const fact = { kind: 'player-cannot-fight', ...one } as const
    rows.push({ id: `player-cannot-fight:${one.id}`, fact, severity: 'hint', link: null })
  }
  const { library = [], placed = [] } = input.halfEnemies ?? {}
  if (library.length > 0) {
    const fact = { kind: 'half-enemy', name: library[0].name, others: library.length - 1 } as const
    rows.push({ id: 'half-enemy', fact, severity: 'hint', link: null, ...ifSeveral(library.map(inLibrary)) })
  }
  return [...rows, ...placedRow('half-enemy-here', placed.map(names.place))]
}

const unseenRows = ({ unseenEnemies = 0, unseenPeople = 0 }: PeopleAndThingsInput): CheckupRow[] =>
  (
    [
      { kind: 'enemy-unseen', count: unseenEnemies },
      { kind: 'person-unseen', count: unseenPeople },
    ] as const
  )
    .filter(({ count }) => count > 0)
    .map((fact) => ({ id: fact.kind, fact, severity: 'problem', link: null }))

function unfinishedRow(unfinished: readonly UnfinishedThing[] = []): CheckupRow[] {
  const [first, ...others] = unfinished
  if (!first) return []
  const fact = { kind: 'unfinished', name: first.name, others: others.length } as const
  const places = unfinished.map(
    ({ name, mapName = null, link }): UsageOwnerRow => ({ ownerKind: 'thing', ownerName: name, mapName, link }),
  )
  return [{ id: 'unfinished', fact, severity: 'hint', link: first.link, ...ifSeveral(places) }]
}

function neverHappensRow(kind: 'never-happens' | 'never-its-turn', cutOff: readonly NeverHappens[] = []): CheckupRow[] {
  const [first, ...others] = cutOff
  if (!first) return []
  const fact = { kind, owner: first.owner, others: others.length } as const
  const places = cutOff.map(({ owner, mapName = null, link }) => ({ ...owner, mapName, link }))
  return [{ id: kind, fact, severity: 'hint', link: first.link, ...ifSeveral(places) }]
}

/** Hints: they stand there, and nothing is broken. */
function withoutStopsRows(walkers: readonly WalkerWithoutStops[], names: MapNames): CheckupRow[] {
  const rows = walkers.slice(0, CHECKUP_MAX_ROWS_PER_KIND).map(
    ({ mapId, placementId, name }): CheckupRow => ({
      id: `no-stops:${mapId}:${placementId}`,
      fact: { kind: 'no-stops', name, mapName: names.of(mapId) },
      severity: 'hint',
      link: { action: 'win.focus-placement', target: [mapId, placementId] },
    }),
  )
  return [...rows, ...moreRow('more-no-stops', 'hint', walkers.map(names.place))]
}
