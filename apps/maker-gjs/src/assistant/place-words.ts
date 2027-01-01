import { isOnlyThere, type PlaceLetters, type PlaceThing, SIGNS, ThingRole } from '@pixelrpg/engine/stage'

/** So many letters stand together between two blanks. */
const GROUP = 8

/** What a role is, said of somebody or something. */
export const ROLES: Readonly<Record<ThingRole, string>> = {
  [ThingRole.Door]: 'door',
  [ThingRole.Enemy]: 'enemy',
  [ThingRole.Shop]: 'sells',
  [ThingRole.Inn]: 'one can sleep there',
  [ThingRole.Item]: 'to take',
  [ThingRole.Talks]: 'talks',
  [ThingRole.Friend]: 'comes along',
  [ThingRole.Helper]: 'comes along and helps in fights',
  [ThingRole.Acts]: 'something happens there',
  [ThingRole.Start]: 'the hero begins there',
  [ThingRole.Scenery]: 'scenery',
}

/** The map in letters with the numbers of its columns and rows, which may begin below or above 0. */
export function placeRows({ rows, area }: Pick<PlaceLetters, 'rows' | 'area'>): string {
  const numbers = rows.map((_, i) => String(area.y + i))
  const margin = Math.max(...numbers.map(({ length }) => length))
  // The number of a column stands above the first letter of its group.
  const heads = Array.from({ length: Math.ceil(area.columns / GROUP) }, (_, i) =>
    String(area.x + i * GROUP).padEnd(GROUP),
  )
  return [
    `${' '.repeat(margin)}  ${heads.join(' ')}`.trimEnd(),
    ...rows.map(
      (row, i) => `${numbers[i].padStart(margin)}| ${row.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join(' ')}`,
    ),
  ].join('\n')
}

/**
 * All a picture of the place shows, and what it does not show: who is away, and where nobody gets to.
 * `shared` are the lines about tiles more than one is put on (`shared-tiles.ts`).
 */
export function placeWords(place: PlaceLetters, shared: readonly string[] = []): string {
  const { heroes, things, painted, away } = place
  const outOfReach = place.outOfReach.filter((patch) => touches(patch, place.area))
  const [scenery, others] = [things.filter(isOnlyThere), things.filter((thing) => !isOnlyThere(thing))]
  const [seen, unlettered] = [others.filter(({ letter }) => letter), others.filter(({ letter }) => !letter)]
  const lost = others.filter(({ isInReach }) => !isInReach)
  return [
    ...letterWords(place),
    ...heroes.map(({ letter, x, y, facing }) => `${letter} a hero at ${x},${y}, looks ${facing}`),
    ...thingLines(seen),
    ...(unlettered.length > 0 ? ['No letter was left for these; a smaller part has one for each:'] : []),
    ...thingLines(unlettered),
    ...shared,
    ...paintedWords(painted),
    ...listed('Scenery put there', scenery),
    ...traceWords(place),
    ...listed('Not there at this moment', away),
    ...listed('Nobody gets there on foot now', lost),
    ...(outOfReach.length > 0 ? [`Ground nobody gets to on foot now: ${placesTold(outOfReach.map(patchWords))}.`] : []),
  ].join('\n')
}

/** Only the letters, and who and what they stand for: enough to see where something came. */
export function placeInShort(place: PlaceLetters): string {
  const seen = place.things.filter((thing) => thing.letter && !isOnlyThere(thing))
  return [...letterWords(place), ...thingLines(seen)].join('\n')
}

/** The same of a map there was not: what is painted there is new as well, and the letters have only walls for it. */
export const placeOfNewMap = (place: PlaceLetters): string =>
  [placeInShort(place), ...paintedWords(place.painted)].join('\n')

function letterWords(place: PlaceLetters): string[] {
  const { name, map, area, grounds } = place
  const signs = [
    `${SIGNS.wall} wall`,
    `${SIGNS.behind} one is behind something`,
    ...Object.entries(grounds).map(([letter, ground]) => `${letter} ${ground}`),
  ]
  return [
    `${name} (${map}), columns ${area.x} to ${area.x + area.columns - 1}, rows ${area.y} to ${area.y + area.rows - 1}. Places are column,row.`,
    placeRows(place),
    `${signs.join(' · ')}.`,
  ]
}

/** What somebody left on the floor; the letters do not have it, for one walks over it. */
export const traceWords = ({ traces }: Pick<PlaceLetters, 'traces'>): string[] =>
  traces.length > 0 ? [`Left on the floor by who walked there: ${byName(traces, ({ x, y }) => `${x},${y}`)}.`] : []

/** Things of one name that do the same share a line, for a path of footprints is one thing to who reads it. */
function thingLines(things: readonly PlaceThing[]): string[] {
  const does = (thing: PlaceThing) =>
    [
      rolesTold(thing),
      ...(thing.hearts ? [heartsTold(thing.hearts)] : []),
      ...thing.leadsTo.map((to) => `to ${to.map} ${to.x},${to.y}`),
    ].join(' ')
  const alike = Map.groupBy(things, (thing) => JSON.stringify([thing.letter, thing.name, does(thing)]))
  return [...alike.values()].map((some) => {
    const places = some.map(({ id, x, y }) => `${x},${y} [${id}]`).join(', ')
    return `${some[0].letter ?? '-'} ${some[0].name}, ${does(some[0])}: ${places}`
  })
}

export const isOnlyToLift = ({ role, canBeLifted }: Pick<PlaceThing, 'role' | 'canBeLifted'>): boolean =>
  canBeLifted && role === ThingRole.Scenery

/** What one can do with it. What has words is read by the one button and lifted by the other. */
export function rolesTold(thing: Pick<PlaceThing, 'role' | 'canBeLifted'>): string {
  if (isOnlyToLift(thing)) return 'can be lifted'
  return `${ROLES[thing.role]}${thing.canBeLifted ? ', "press hit" lifts it' : ''}`
}

/** `with 2 hearts`, and `with 1 of 2 hearts` once somebody hit it. */
export const heartsTold = ({ hp, maxHp }: NonNullable<PlaceThing['hearts']>): string =>
  `with ${hp === maxHp ? '' : `${hp} of `}${maxHp} ${maxHp === 1 ? 'heart' : 'hearts'}`

export const byName = <T extends { readonly name: string | null }>(all: readonly T[], placeOf: (one: T) => string) =>
  [...Map.groupBy(all, ({ name }) => name ?? 'without a name')]
    .map(([name, some]) => `${name} ${placesTold(some.map(placeOf))}`)
    .join('; ')

/** So many places of things with one name are told; who needs all of them looks at a part. */
const PLACES = 12

function placesTold(places: readonly string[]): string {
  const told = places.slice(0, PLACES).join(' ')
  return places.length > PLACES ? `${told} and ${places.length - PLACES} more` : told
}

const listed = (title: string, all: readonly Pick<PlaceThing, 'name' | 'x' | 'y'>[]): string[] =>
  all.length > 0 ? [`${title}: ${byName(all, ({ x, y }) => `${x},${y}`)}.`] : []

const paintedWords = (all: PlaceLetters['painted']): string[] =>
  all.length > 0 ? [`Painted there: ${byName(all, (one) => `${boxWords(one)}${partWords(one)}`)}.`] : []

export const boxWords = ({ from, to }: Pick<PlaceLetters['painted'][number], 'from' | 'to'>) => {
  const [start, end] = [from.join(','), to.join(',')]
  return start === end ? start : `${start}..${end}`
}

/** The painted door of a house: the letters have only a wall there. */
export const partWords = ({ parts = [] }: Pick<PlaceLetters['painted'][number], 'parts'>) =>
  parts.length > 0 ? ` (${parts.map(({ name, x, y }) => `${name} ${x},${y}`).join(', ')})` : ''

/** Who asks for a part of a map wants to know of that part. */
const touches = ({ from, to }: PlaceLetters['outOfReach'][number], { x, y, columns, rows }: PlaceLetters['area']) =>
  from[0] < x + columns && to[0] >= x && from[1] < y + rows && to[1] >= y

const patchWords = ({ tiles, from, to }: PlaceLetters['outOfReach'][number]) =>
  tiles === 1 ? from.join(',') : `${from.join(',')}..${to.join(',')} (${tiles} tiles)`
