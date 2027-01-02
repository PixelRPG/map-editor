import { Actor, type Entity } from 'excalibur'

import type { AwayThing } from '../components/away-things.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { DroppedThingComponent } from '../components/dropped-thing.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { StatsRuntimeComponent } from '../components/stats-runtime.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { findArrivals } from '../format/arrivals.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { isLiftable, isReadAndLifted } from '../services/action-word.ts'
import { actorFootOffset, actorTile } from '../services/actor-tile.ts'
import { howAway } from '../services/away-things.ts'
import { whose } from '../services/hero-arrival.ts'
import { heroesIn, sitsOut } from '../services/heroes.ts'
import { mapLeft, mapTop } from '../services/map-bounds.ts'
import { seatsOf } from '../services/seats.ts'
import { isTileOpen } from '../services/tile-entry.ts'
import { type PictureAt, picturesAt } from '../services/tile-surface.ts'
import type { Facing } from '../types/data/index.ts'
import type { GameProjectData } from '../types/data/GameProjectData.ts'
import { playedText } from '../types/data/LocalizedText.ts'
import type { ObjectPlacement } from '../types/data/ObjectPlacement.ts'
import { seatNumber } from '../utils/players.ts'
import { SessionState } from '../utils/session-state.ts'
import { type PaintedThing, paintedIn } from './painted-things.ts'
import { givenLetters, SIGNS } from './place-signs.ts'
import { type OpenPatch, reachIn, type TileReach } from './place-reach.ts'
import { isOnlyThere, ThingRole, roleOf } from './thing-role.ts'
import type { TileArea } from './tile-area.ts'

/** A placed thing or a person. */
export interface PlaceThing {
  /** The id of its placement. */
  readonly id: string
  readonly name: string
  /** Where it is now; somebody who walks may have left the tile they were put on. */
  readonly x: number
  readonly y: number
  readonly role: ThingRole
  /** A hero can take it over the head, which opens the way where it stood. */
  readonly canBeLifted: boolean
  /** Its letter in the rows; `null` for scenery, which is a wall there or nothing, and when all letters are taken. */
  readonly letter: string | null
  /** Where one gets to through it. */
  readonly leadsTo: readonly { readonly map: string; readonly x: number; readonly y: number }[]
  /** Whether a hero gets to its tile or to one beside it, on foot and as the map is now. */
  readonly isInReach: boolean
  /** Of an enemy one can beat. */
  readonly hearts: PlaceHero['hearts']
}

/** What is not there at this moment of the story, or since it was thrown. */
export interface AwayPlaceThing extends Pick<PlaceThing, 'id' | 'name' | 'x' | 'y'> {
  /** What became of it when it was thrown; `null` = nothing of that kind. */
  readonly how: AwayThing['how'] | null
}

export interface PlaceHero {
  readonly playerId: string
  readonly letter: string
  readonly x: number
  readonly y: number
  readonly facing: Facing
  /** What they have over the head, and is on no tile meanwhile. */
  readonly carries: Pick<PlaceThing, 'id' | 'name'> | null
  /** `null` where nobody has any. */
  readonly hearts: { readonly hp: number; readonly maxHp: number } | null
  /** No hearts are left and the others play on: they are in no picture and come back by themselves. */
  readonly isOut: boolean
}

/**
 * A place in words: what a picture of it shows, for whoever cannot see it. One
 * letter for each tile. {@link SIGNS} says what those stand for that are the
 * same on every map, `grounds` and the things what the others are.
 */
export interface PlaceLetters {
  readonly map: string
  readonly name: string
  readonly area: TileArea
  readonly rows: readonly string[]
  /** Letter → name of the ground. */
  readonly grounds: Readonly<Record<string, string>>
  readonly heroes: readonly PlaceHero[]
  /** Houses, trees, tables: what is painted there above the ground. The rows have only a wall for them. */
  readonly painted: readonly PaintedThing[]
  /** Who and what is there now, on the tiles of `area`. */
  readonly things: readonly PlaceThing[]
  /** What somebody left on the floor where they walked, by the name of its picture. No tile is taken by it. */
  readonly traces: readonly { readonly name: string | null; readonly x: number; readonly y: number }[]
  /** What was put there and is not there at this moment of the story. */
  readonly away: readonly AwayPlaceThing[]
  /** Ground of the whole map nobody gets to on foot now, the largest first. */
  readonly outOfReach: readonly OpenPatch[]
}

/** The map a run is on, as it is now. */
export function lettersOf(scene: MapScene, project: GameProjectData, area?: TileArea): PlaceLetters {
  const { mapResource } = scene
  const { mapData } = mapResource
  const whole = { x: mapLeft(mapData), y: mapTop(mapData), columns: mapData.columns, rows: mapData.rows }
  const shown = area ?? whole
  const isShown = ({ x, y }: At) =>
    x >= shown.x && y >= shown.y && x < shown.x + shown.columns && y < shown.y + shown.rows
  const heroes = heroesOf(scene, project)
  const doors = Map.groupBy(findArrivals(project, [mapData]), ({ from }) => from?.placementId)
  const placed = placementsOf(scene, project, mapData.objectPlacements ?? [])
  const reach = reachIn(mapResource, whole, heroes, (x, y) =>
    placed.there
      .filter((thing) => thing.x === x && thing.y === y)
      .flatMap(({ id }) => doors.get(id) ?? [])
      .filter(({ mapId }) => mapId === mapData.id),
  )
  const things = withLetters(placed.there.filter(isShown)).map(
    (thing): PlaceThing => ({
      ...thing,
      leadsTo: (doors.get(thing.id) ?? []).map(({ mapId, tileX, tileY }) => ({ map: mapId, x: tileX, y: tileY })),
      isInReach: isBeside(reach, thing),
    }),
  )
  const { rows, names } = groundOf(mapResource, shown)
  return {
    map: mapData.id,
    name: project.maps.find(({ id }) => id === mapData.id)?.name ?? mapData.name ?? mapData.id,
    area: shown,
    rows: withThings(rows, shown, [...things, ...heroes.filter(({ isOut }) => !isOut)]),
    grounds: names,
    heroes: heroes.filter(isShown),
    painted: paintedIn(mapResource, shown),
    things,
    traces: tracesOn(scene).filter(isShown),
    away: placed.away
      .filter((thing) => isShown(thing) && !heroes.some(({ carries }) => carries?.id === thing.id))
      .map(({ id, name, x, y }) => ({ id, name, x, y, how: howAway(scene, id) })),
    outOfReach: reach.left,
  }
}

type At = { readonly x: number; readonly y: number }

/**
 * Doors have all the same letter, whoever has the same name shares one, and scenery needs none.
 * What one can only lift chooses last, for of crates and pots there may be many.
 */
function withLetters(things: readonly Placed[]): (Placed & Pick<PlaceThing, 'letter'>)[] {
  const named = things.filter((thing) => thing.role !== ThingRole.Door && !isOnlyThere(thing))
  const [loose, others] = [true, false].map((isLoose) =>
    named.filter(({ role }) => (role === ThingRole.Scenery) === isLoose).map(({ name }) => name),
  )
  const first = givenLetters(others, 'upper', [SIGNS.door])
  const taken = [SIGNS.door, ...first.values()]
  const more = givenLetters(
    loose.filter((name) => !first.has(name)),
    'upper',
    taken,
  )
  const letterOf = (thing: Placed) => {
    if (thing.role === ThingRole.Door) return SIGNS.door
    return isOnlyThere(thing) ? null : (first.get(thing.name) ?? more.get(thing.name) ?? null)
  }
  return things.map((thing) => ({ ...thing, letter: letterOf(thing) }))
}

/** The ground with what stands on it; the last of `things` is on top. */
function withThings(
  rows: readonly string[],
  { x: left, y: top }: TileArea,
  things: readonly (At & Pick<PlaceThing, 'letter'>)[],
): string[] {
  const above = new Map(things.flatMap(({ letter, x, y }) => (letter ? [[`${x},${y}`, letter]] : [])))
  return rows.map((row, r) => [...row].map((sign, c) => above.get(`${left + c},${top + r}`) ?? sign).join(''))
}

function heroesOf(scene: MapScene, { entityLibrary = [] }: GameProjectData): PlaceHero[] {
  const { tileWidth, tileHeight, objectPlacements = [] } = scene.mapResource.mapData
  const carriedBy = (hero: Actor) => {
    const id = hero.get(CarriesComponent)?.thing.get(PlacementIdComponent)?.id
    const placement = objectPlacements.find((one) => one.id === id)
    return placement
      ? { id: placement.id, name: resolvePlacementDefinition(placement, entityLibrary)?.name ?? '' }
      : null
  }
  const seats = seatsOf(scene.engine)
  return heroesIn(scene).map((hero, i) => {
    const { tileX, tileY } = actorTile(hero.pos.x, hero.pos.y, actorFootOffset(hero), tileWidth, tileHeight)
    const facing = hero.get(PlayerActorComponent)?.facing ?? 'down'
    const number = seatNumber(seats, whose(hero), i + 1)
    const letter = number === 1 ? SIGNS.hero : String(number)
    return {
      ...{ playerId: whose(hero), letter, x: tileX, y: tileY, facing, carries: carriedBy(hero) },
      hearts: heartsOf(hero),
      isOut: sitsOut(hero),
    }
  })
}

function heartsOf(entity: Entity): PlaceHero['hearts'] {
  const { hp, maxHp } = entity.get(StatsRuntimeComponent) ?? {}
  return hp === undefined || maxHp === undefined ? null : { hp, maxHp }
}

type Placed = Omit<PlaceThing, 'letter' | 'leadsTo' | 'isInReach'>

/** What a run knows of a thing, and its definition does not. */
type Body = Pick<Placed, 'x' | 'y' | 'hearts' | 'canBeLifted'> & { readonly friend: CompanionComponent | null }

function bodiesIn(scene: MapScene): Map<string, Body> {
  const { tileWidth, tileHeight } = scene.mapResource.mapData
  const bodies = new Map<string, Body>()
  for (const entity of scene.world.entities) {
    const [id, tile] = [entity.get(PlacementIdComponent)?.id, entity.get(TileTransformComponent)]
    if (id === undefined || !tile) continue
    // Whoever takes a step has the next tile already, and is seen on the one they come from.
    const seen =
      entity instanceof Actor && actorTile(entity.pos.x, entity.pos.y, actorFootOffset(entity), tileWidth, tileHeight)
    const { tileX: x, tileY: y } = seen || tile
    const companion = entity.get(CompanionComponent)
    const friend = companion?.following ? companion : null
    bodies.set(id, {
      x,
      y,
      friend,
      hearts: heartsOf(entity),
      canBeLifted: isLiftable(entity) || isReadAndLifted(entity),
    })
  }
  return bodies
}

const friendRole = ({ home }: CompanionComponent) => (home.helps === true ? ThingRole.Helper : ThingRole.Friend)

function placementsOf(scene: MapScene, project: GameProjectData, placements: readonly ObjectPlacement[]) {
  const bodies = bodiesIn(scene)
  const [there, away]: [Placed[], Placed[]] = [[], []]
  for (const placement of placements) {
    const definition = resolvePlacementDefinition(placement, project.entityLibrary ?? [])
    if (!definition) continue
    const { id, tileX, tileY } = placement
    const body = bodies.get(id)
    const { x, y } = body ?? { x: tileX, y: tileY }
    const role = body?.friend ? friendRole(body.friend) : roleOf(definition, project)
    const hearts = (role === ThingRole.Enemy && body?.hearts) || null
    ;(body ? there : away).push({
      id,
      name: definition.name,
      x,
      y,
      role,
      hearts,
      canBeLifted: body?.canBeLifted ?? false,
    })
  }
  const known = new Set(placements.map(({ id }) => id))
  const fromElsewhere = [...bodies].flatMap(([id, { friend, x, y }]): Placed[] => {
    if (!friend || known.has(id)) return []
    const name = playedText(friend.name, project.languages, undefined)
    return [{ id, name, x, y, role: friendRole(friend), hearts: null, canBeLifted: false }]
  })
  return { there: [...there, ...fromElsewhere, ...droppedOn(scene, project)], away }
}

/** What an enemy let fall or a broken thing had in it. It lies there, and is in no file. */
function droppedOn(scene: MapScene, { entityLibrary = [], items, languages }: GameProjectData): Placed[] {
  return scene.world.entities.flatMap((entity) => {
    const thing = entity.get(DroppedThingComponent)?.thing
    if (!thing) return []
    const { id, itemId, tileX: x, tileY: y } = thing
    const item = items?.find((one) => one.id === itemId)?.name
    const name = entityLibrary.find((one) => one.id === itemId)?.name ?? playedText(item, languages, undefined)
    return [{ id, name: name || itemId, x, y, role: ThingRole.Item, hearts: null, canBeLifted: false }]
  })
}

function tracesOn(scene: MapScene): PlaceLetters['traces'] {
  const { mapResource } = scene
  const lying = SessionState.get(scene, GameSaveStateComponent)?.traces.lying ?? []
  return lying
    .filter(({ mapId }) => mapId === mapResource.mapData.id)
    .map(({ picture, tileX: x, tileY: y }) => {
      const sprites = mapResource.getSpriteSetResource(picture.spriteSetId)?.data?.sprites
      return { name: sprites?.find(({ id }) => id === picture.spriteId)?.name ?? null, x, y }
    })
}

/** What is painted there and where one can go, row by row. */
function groundOf(mapResource: MapResource, area: TileArea) {
  const cells = Array.from({ length: area.rows }, (_, r) =>
    Array.from({ length: area.columns }, (_, c) => cellAt(mapResource, area.x + c, area.y + r)),
  )
  const letters = givenLetters(
    cells.flat().flatMap(({ name }) => name ?? []),
    'lower',
  )
  return {
    names: Object.fromEntries([...letters].map(([name, letter]) => [letter, name])),
    rows: cells.map((row) => row.map(({ sign, name }) => sign ?? letters.get(name ?? '') ?? SIGNS.ground).join('')),
  }
}

/** One of {@link SIGNS} or the name of the ground; neither for ground that has none. */
function cellAt(mapResource: MapResource, x: number, y: number): { sign?: string; name?: string } {
  const pictures = [...picturesAt(mapResource, x, y)]
  if (pictures.length === 0) return { sign: SIGNS.nothing }
  if (!isTileOpen(mapResource, x, y, true)) return { sign: SIGNS.wall }
  if (pictures.some(({ plane }) => plane === 'overlay')) return { sign: SIGNS.behind }
  return { name: groundAmong(mapResource, pictures)?.name }
}

/** What the ground at a tile is called, as {@link lettersOf} tells it. Also for a map that is open only for its data. */
export function groundNameAt(mapResource: MapResource, x: number, y: number): string | undefined {
  return groundPictureAt(mapResource, x, y)?.name
}

/** The picture {@link groundNameAt} names, for one that has no name. */
export function groundPictureAt(mapResource: MapResource, x: number, y: number): GroundPicture | undefined {
  return groundAmong(mapResource, [...picturesAt(mapResource, x, y)])
}

/** What one sees as the ground of a tile. */
export type GroundPicture = Pick<PictureAt, 'spriteSetId' | 'spriteId'> & { readonly name?: string }

function groundAmong(mapResource: MapResource, pictures: readonly PictureAt[]): GroundPicture | undefined {
  const ground = pictures.find(({ plane }) => plane === 'ground') ?? pictures[0]
  if (!ground) return undefined
  const { spriteSetId, spriteId } = ground
  const sprites = mapResource.getSpriteSetResource(spriteSetId)?.data?.sprites
  return { spriteSetId, spriteId, name: sprites?.find(({ id }) => id === spriteId)?.name }
}

function isBeside(reach: TileReach, { x, y }: At): boolean {
  const beside = [
    [x, y],
    [x + 1, y],
    [x - 1, y],
    [x, y + 1],
    [x, y - 1],
  ]
  return beside.some(([atX, atY]) => reach.has(atX, atY))
}
