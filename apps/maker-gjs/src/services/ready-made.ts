/**
 * The furnished rooms behind a door, and the door of a house. A room is a piece
 * of a map like those one copies, so somebody can lay it on a map that is there
 * already, too. Empty rooms, caves and houses have any size: the sheet has them (`SpriteSetData.buildings`).
 */

import {
  type BuildingInHand,
  type EntityDefinition,
  isPieceStamp,
  N_,
  NO_TILE,
  type PieceLayer,
  type PieceStamp,
  type SpriteSetData,
  type TileSprite,
  type TileStamp,
} from '@pixelrpg/engine'
import { createThing, type NewThingStore, type ThingPicture } from './new-thing.ts'
import { cellsOf, spritesByCell } from './starter-cells.ts'

// Translators: words somebody may type to find a room with a bed, a table and a fireplace, as many as you like, with spaces between them.
const ROOM = N_('Room rooms furniture bed table indoors inside')
// Translators: words somebody may type to find the inside of a cave, as many as you like, with spaces between them.
const CAVE_ROOM = N_('Room rooms cave caves cavern inside')

/** A room somebody gets behind a door with one tap: a map of its own, as big as its drawings. */
export interface ReadyMadeRoom {
  readonly id: string
  /** To be translated by whoever shows it, like {@link words}. */
  readonly name: string
  /** What somebody types to find it. */
  readonly words: string
  /** From the lowest to the highest: rows of `column,row` in the starter's sheet, a dot for no tile. */
  readonly tiles: readonly string[]
  /** What the choice says about it, under "Make a room inside". */
  readonly about: string
  /** Where the door back out stands: a cell with floor only. */
  readonly door: { readonly x: number; readonly y: number }
  /** Where the hero comes in, beside the door and with nothing solid. */
  readonly arrival: { readonly x: number; readonly y: number }
  /** What is around a door it belongs behind: tiles with one of `tags`, or drawn in `cells`. */
  readonly outside: { readonly tags: readonly string[]; readonly cells?: string }
}

/**
 * The hero walks into a room by its lowest wall and sees the back one. Eight
 * tiles are what a phone held upright shows whole. The first room is the one
 * for a door with nothing around it that tells.
 */
export const ROOMS: readonly ReadyMadeRoom[] = [
  {
    id: 'room-house',
    name: N_('Inside the house'),
    words: ROOM,
    about: N_('With a bed, a fireplace and a door back out'),
    tiles: [
      `8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3
       8,3 8,3 8,3 8,3 8,3 8,3 8,3 8,3`,
      `16,12 14,12 14,12 14,12 14,12 14,12 14,12 17,12
       15,13 17,16 18,16 18,16 18,16 18,16 19,16 15,13
       15,13 .     .     .     .     .     .     15,13
       15,13 .     .     .     .     .     .     15,13
       15,13 .     .     .     .     .     .     15,13
       15,13 .     .     .     .     .     .     15,13
       15,13 .     .     .     .     .     .     15,13
       16,13 14,12 14,12 14,12 .     14,12 14,12 17,13`,
      `.     .     .     .     .     .     .     .
       .     .     44,4  .     .     55,9  .     .
       .     15,3  .     .     .     55,10 42,12 .
       .     15,4  .     10,13 11,13 12,13 .     .
       .     .     .     10,14 11,14 12,14 .     .
       .     21,3  .     10,15 11,15 12,15 .     .
       .     26,3  .     .     .     .     23,1  .
       .     .     .     .     .     .     .     .`,
    ],
    door: { x: 4, y: 7 },
    arrival: { x: 4, y: 6 },
    outside: { tags: ['building'] },
  },
  {
    id: 'room-cave',
    name: N_('Inside the cave'),
    words: CAVE_ROOM,
    about: N_('With rocks, a torch and a door back out'),
    tiles: [
      `6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0
       6,0 6,0 6,0 6,0 6,0 6,0 6,0 6,0`,
      `23,19 24,19 24,19 24,19 24,19 24,19 24,19 25,19
       23,20 24,20 24,20 24,20 24,20 24,20 24,20 25,20
       56,21 .     17,7  .     .     .     .     55,21
       54,21 .     .     .     .     .     .     56,21
       55,21 .     .     .     .     .     .     54,21
       56,21 54,19 .     .     .     .     .     55,21
       54,21 .     .     .     .     .     48,4  56,21
       55,21 56,21 54,21 55,21 .     56,21 54,21 55,21`,
    ],
    door: { x: 4, y: 7 },
    arrival: { x: 4, y: 6 },
    // The sheet calls the grey wall of the cave a house.
    outside: { tags: ['rock'], cells: '23,19 24,19 25,19 23,20 24,20 25,20' },
  },
]

/** The starter's door, shut and open, in its sheet. */
const DOOR = ['38,2', '37,1']

/**
 * `made` with the tiles of `sheet`, a game's own copy of the starter's; `null`
 * where a tile was taken out of it. `doorId` = the thing that stands in its doorway.
 */
export function readyMadeStamp(
  made: Pick<ReadyMadeRoom, 'tiles'> & Partial<Pick<ReadyMadeRoom, 'door'>>,
  sheet: SpriteSetData,
  doorId?: string | null,
): PieceStamp | null {
  const drawings = made.tiles.map(cellsOf)
  const [rows, columns] = [drawings[0].length, drawings[0][0].length]
  const spriteAt = spritesByCell(sheet)
  let isWhole = true
  const tileOf = (at: string): TileSprite[] => {
    if (at === '.') return []
    const spriteId = spriteAt.get(at)
    if (spriteId === undefined) isWhole = false
    return spriteId === undefined ? [] : [{ spriteSetId: sheet.id, spriteId }]
  }
  const stacks = Array.from({ length: rows * columns }, (_, index) =>
    drawings.flatMap((drawing) => tileOf(drawing[Math.floor(index / columns)][index % columns])),
  )
  const layers: PieceLayer[] = [{ ...place('ground'), cells: stacks }]
  if (!isWhole) return null
  const things = made.door &&
    doorId && [
      {
        ...place('hero'),
        ...made.door,
        placement: { id: 'door', layerId: '', tileX: made.door.x, tileY: made.door.y, defId: doorId },
      },
    ]
  // From no map: every map lays it by the heights of its own layers, and gives the tiles their numbers.
  const piece = { mapId: '', layers, ...(things ? { things } : {}) }
  const stamp: TileStamp = { columns, rows, spriteIds: stacks.map(() => 0), piece }
  return isPieceStamp(stamp) ? stamp : null
}

const place = <P extends PieceLayer['plane']>(plane: P) => ({ layerId: '', plane, level: 0 })

/** The pictures of the starter's door in `sheet`, shut and open; `null` where it has none. */
export function doorPicture(sheet: SpriteSetData): ThingPicture | null {
  const spriteAt = spritesByCell(sheet)
  const [shut, open] = DOOR.map((at) => spriteAt.get(at))
  return shut === undefined ? null : { spriteSetId: sheet.id, ids: open === undefined ? [shut] : [shut, open] }
}

/** What the door of a building or a room looks like. */
export interface DoorLook {
  readonly picture: ThingPicture | null
  /** It is the one drawn in the building, and no other door fits there. */
  readonly isDrawn: boolean
}

export const starterDoor = (sheet: SpriteSetData | null): DoorLook => ({
  picture: sheet && doorPicture(sheet),
  isDrawn: false,
})

/** The door in `building`: that of the starter where `starter` is the sheet it is made of, else the one in its drawing. */
export function doorOfBuilding({ plan, spriteSetId }: BuildingInHand, starter: SpriteSetData | null): DoorLook {
  if (starter) return starterDoor(starter)
  const { door, inside, tiles } = plan
  // In a doorway one goes through from inside there is only the floor.
  const drawn = door && !inside ? tiles.map((layer) => layer[door.y][door.x]).filter((tile) => tile !== NO_TILE) : []
  const highest = drawn.at(-1)
  return highest === undefined
    ? { picture: null, isDrawn: false }
    : { picture: { spriteSetId, ids: [highest] }, isDrawn: true }
}

/**
 * The door for a ready-made house: one the game has that leads nowhere yet and
 * that no key opens, else a new one that looks like `look`. Where it leads is asked of the door on the map.
 */
export function doorForHouse(
  store: NewThingStore,
  { picture, isDrawn }: DoorLook,
  translate: (msgid: string) => string,
): string | null {
  const isLike = ({ components }: EntityDefinition) =>
    components.some(
      ({ type, spriteSetId, spriteId }) =>
        type === 'visual' && spriteSetId === picture?.spriteSetId && spriteId === picture?.ids[0],
    )
  const known = store.data?.entityLibrary?.find((thing) => isPlainDoor(thing) && (!isDrawn || isLike(thing)))
  return known?.id ?? createThing(store, [], 'door', translate, { picture: picture ?? undefined })?.id ?? null
}

function isPlainDoor({ editorData, components }: EntityDefinition): boolean {
  const list = components.find(({ type }) => type === 'actions')?.actions
  const steps = Array.isArray(list) ? list : []
  const [visual, teleport] = ['visual', 'teleport'].map((part) => components.find(({ type }) => type === part))
  return (
    editorData?.template === 'door' &&
    !!visual?.spriteSetId &&
    !!teleport &&
    !teleport.targetMapId &&
    steps.every(({ type }) => type === 'set-flag')
  )
}
