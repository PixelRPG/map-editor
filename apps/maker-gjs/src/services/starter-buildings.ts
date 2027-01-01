/**
 * The buildings of the starter's sheet, each as big as somebody wants it
 * (`BuildingPlan` in the engine). They are in the app and not in the sheet, so
 * games with an older copy of the sheet have them too.
 */

import { type BuildingPlan, N_, NO_TILE, type SpriteSetData } from '@pixelrpg/engine'
import { cellsOf, spritesByCell } from './starter-cells.ts'

export interface StarterBuilding extends Omit<BuildingPlan, 'tiles' | 'windows' | 'mixed' | 'colours'> {
  /** To be translated by whoever shows it, like {@link words}. */
  readonly name: string
  /** What somebody types to find it. */
  readonly words: string
  /** From the lowest to the highest: rows of `column,row` in the starter's sheet, a dot for no tile. */
  readonly tiles: readonly string[]
  readonly windows: {
    readonly cells: string
    readonly rows: readonly number[]
    readonly among?: readonly number[]
  }
  readonly mixed?: string
  /** The cells of a part in the colour of the drawing. */
  readonly colours: readonly { readonly id: BuildingPart; readonly cells: string }[]
}

/** A part of a building that has a colour of its own. */
export type BuildingPart = 'wall' | 'roof' | 'stone' | 'flag' | 'awning' | 'floor' | 'rock'

/** What a part is called beside its colours. */
export const PART_NAMES: Readonly<Record<BuildingPart, string>> = {
  // Translators: a part of a house, above the colours it can have.
  wall: N_('Wall'),
  // Translators: a part of a house, above the colours it can have.
  roof: N_('Roof'),
  stone: N_('Wall'),
  // Translators: the flags on the towers of a castle, above the colours they can have.
  flag: N_('Flags'),
  // Translators: the striped cloth over a market stall, above the colours it can have.
  awning: N_('Cloth'),
  // Translators: the floor of a room, above the colours it can have.
  floor: N_('Floor'),
  // Translators: the rocks around a cave, above the colours they can have.
  rock: N_('Rocks'),
}

const [SAND, GREY, BLUE, BROWN, ORANGE] = [N_('Sand'), N_('Grey'), N_('Light blue'), N_('Brown'), N_('Orange')]
const [RED, TURQUOISE, GREEN] = [N_('Red'), N_('Turquoise'), N_('Green')]
const [WOOD, LIGHT] = [N_('Wood'), N_('Light')]

interface Colour {
  /** How many columns of the sheet it is from the one drawn here: most parts are there four times side by side. */
  readonly by: number
  /** And how many rows. */
  readonly down?: number
  readonly name: string
}

export const COLOURS: Readonly<Record<BuildingPart, readonly Colour[]>> = {
  wall: [
    { by: 0, name: SAND },
    { by: 7, name: GREY },
    { by: 14, name: BLUE },
    { by: 21, name: BROWN },
  ],
  roof: [
    { by: 0, name: ORANGE },
    { by: -7, name: SAND },
    { by: 7, name: BLUE },
    { by: 14, name: BROWN },
  ],
  // A castle begins grey, and has a colour of its own.
  stone: [
    { by: 0, name: GREY },
    { by: -7, name: SAND },
    { by: 7, name: BLUE },
    { by: 14, name: BROWN },
  ],
  flag: [
    { by: 0, name: RED },
    { by: 0, down: 3, name: TURQUOISE },
    { by: 0, down: 6, name: GREEN },
  ],
  awning: [
    { by: 0, name: ORANGE },
    { by: 1, name: GREEN },
  ],
  floor: [
    { by: 0, name: WOOD },
    { by: -3, down: -1, name: BROWN },
    { by: -2, down: -1, name: GREY },
    { by: -1, down: -1, name: LIGHT },
  ],
  rock: [
    { by: 0, name: GREY },
    { by: 0, down: -2, name: BROWN },
    { by: 0, down: -1, name: N_('Brown with grass') },
    { by: 0, down: 1, name: N_('Grey with grass') },
  ],
}

// Translators: words somebody may type to find a ready-made house, as many as you like, with spaces between them. The first word is shown as an example.
const HOUSE = N_('House houses building home village')

// The plain middle comes first: it is the picture of the colour.
const WALL = '18,15 17,15 19,15 17,16 18,16 19,16'
const ROOF = '25,22 24,21 25,21 26,21 24,22 26,22 24,23 25,23 26,23'

const STONE = '25,15 24,14 25,14 26,14 24,15 26,15 24,16 25,16 26,16'

/** What rows come in as a house gets taller: a little less than half of them are roof. */
const wallsAndRoof = (wall: number, roof: number) => [wall, wall, roof, wall, roof]

/** Only the ridge of a roof is above the hero: the rest stops them, or one would walk through the house. */
export const STARTER_BUILDINGS: readonly StarterBuilding[] = [
  {
    id: 'house',
    name: N_('House'),
    words: HOUSE,
    tiles: [
      `24,21 25,21 26,21
       24,22 25,22 26,22
       24,23 25,23 26,23
       17,15 18,15 19,15
       17,16 18,16 19,16`,
    ],
    above: 1,
    rows: [0, 2, 3, 4],
    wider: [1],
    taller: wallsAndRoof(3, 1),
    door: { x: 1, y: 4 },
    windows: { cells: '44,4', rows: [3] },
    colours: [
      { id: 'wall', cells: WALL },
      { id: 'roof', cells: ROOF },
    ],
  },
  {
    id: 'house-gable',
    // Translators: a house with a pointed roof in the middle of its front.
    name: N_('Gable house'),
    words: HOUSE,
    tiles: [
      `.     .     .     .     .     .
       .     .     .     .     .     .
       .     .     .     .     .     .
       .     .     18,15 18,15 .     .
       17,15 18,15 18,15 18,15 18,15 19,15
       17,16 18,16 18,16 18,16 18,16 19,16`,
      `.     .     20,21 21,21 .     .
       24,21 25,21 20,22 21,22 25,21 26,21
       24,22 25,22 20,22 21,22 25,22 26,22
       24,23 25,23 20,23 21,23 25,23 26,23
       .     .     .     .     .     .
       .     .     .     .     .     .`,
    ],
    above: 1,
    columns: [0, 2, 3, 5],
    rows: [0, 1, 3, 4, 5],
    wider: [1, 4],
    taller: wallsAndRoof(4, 2),
    door: { x: 2, y: 5 },
    windows: { cells: '44,4', rows: [4] },
    colours: [
      { id: 'wall', cells: WALL },
      { id: 'roof', cells: `${ROOF} 20,21 21,21 20,22 21,22 20,23 21,23` },
    ],
  },
  {
    id: 'castle',
    name: N_('Castle'),
    // Translators: words somebody may type to find a ready-made castle, as many as you like, with spaces between them. The first word is shown as an example.
    words: N_('Castle castles tower towers fortress knight'),
    // Two towers, and a wall with the gate between them.
    tiles: [
      `24,14 25,14 26,14 .     24,14 25,14 26,14
       24,15 25,15 26,15 .     24,15 25,15 26,15
       24,15 25,15 26,15 25,14 24,15 25,15 26,15
       24,15 25,15 26,15 25,15 24,15 25,15 26,15
       24,16 25,16 26,16 25,16 24,16 25,16 26,16`,
      `.     .     .     .     .     .     .
       .     51,0  .     .     .     51,0  .
       .     .     .     .     .     .     .
       .     .     .     .     .     .     .
       .     .     .     .     .     .     .`,
    ],
    above: 1,
    wider: [3],
    taller: [3],
    door: { x: 3, y: 4 },
    windows: { cells: '45,8', rows: [3], among: [3] },
    colours: [
      { id: 'stone', cells: STONE },
      { id: 'flag', cells: '51,0' },
    ],
  },
  {
    id: 'stall',
    name: N_('Market stall'),
    // Translators: words somebody may type to find a ready-made market stall, as many as you like, with spaces between them. The first word is shown as an example.
    words: N_('Market stall stalls shop booth sell'),
    // Between the cloth and the counter somebody can stand.
    tiles: [
      `10,1 10,0 10,2
       10,3 .    11,3
       11,5 10,4 12,6`,
    ],
    above: 1,
    wider: [1],
    windows: { cells: '13,4 11,4 12,4', rows: [2], among: [1] },
    colours: [{ id: 'awning', cells: '10,0 10,1 10,2' }],
  },
  {
    id: 'room',
    name: N_('Room'),
    // Translators: words somebody may type to find an empty room, as many as you like, with spaces between them. The first word is shown as an example.
    words: N_('Room rooms indoors inside walls'),
    tiles: [
      `8,3   8,3   8,3   8,3   8,3
       8,3   8,3   8,3   8,3   8,3
       8,3   8,3   8,3   8,3   8,3
       8,3   8,3   8,3   8,3   8,3
       8,3   8,3   8,3   8,3   8,3`,
      `16,12 14,12 14,12 14,12 17,12
       15,13 17,16 18,16 19,16 15,13
       15,13 .     .     .     15,13
       15,13 .     .     .     15,13
       16,13 14,12 14,12 14,12 17,13`,
    ],
    inside: 'door',
    wider: [2],
    taller: [2],
    door: { x: 2, y: 4 },
    windows: { cells: '44,4', rows: [1], among: [1, 2, 3] },
    colours: [
      { id: 'wall', cells: '18,16 17,16 19,16 16,12 14,12 17,12 15,13 16,13 17,13' },
      { id: 'floor', cells: '8,3' },
    ],
  },
  {
    id: 'cave',
    name: N_('Cave'),
    // Translators: words somebody may type to find a ready-made cave, as many as you like, with spaces between them. The first word is shown as an example.
    words: N_('Cave caves cavern'),
    tiles: [
      `6,0   6,0   6,0   6,0   6,0
       6,0   6,0   6,0   6,0   6,0
       6,0   6,0   6,0   6,0   6,0
       6,0   6,0   6,0   6,0   6,0
       6,0   6,0   6,0   6,0   6,0`,
      `23,19 24,19 24,19 24,19 25,19
       23,20 24,20 24,20 24,20 25,20
       54,21 .     .     .     54,21
       54,21 .     .     .     54,21
       54,21 54,21 54,21 54,21 54,21`,
    ],
    inside: 'gap',
    wider: [2],
    taller: [2],
    door: { x: 2, y: 4 },
    windows: { cells: '17,7', rows: [1], among: [1, 2, 3] },
    mixed: '54,21 55,21 56,21',
    colours: [
      { id: 'stone', cells: '24,19 23,19 25,19 23,20 24,20 25,20' },
      { id: 'rock', cells: '54,21 55,21 56,21' },
    ],
  },
]

/** A building of one game, and how its parts can look; the colours are in the order of the plan. */
export interface PlannedBuilding {
  readonly plan: BuildingPlan
  /** A part is shown by one of its tiles. */
  readonly parts: readonly { readonly id: BuildingPart; readonly colours: readonly { name: string; tile: number }[] }[]
}

/** `building` made of the tiles of `sheet`, a game's own copy of the starter's; `null` where one of them was taken out. */
export function planOf(
  { name: _name, words: _words, tiles, windows, mixed, colours, ...rest }: StarterBuilding,
  sheet: SpriteSetData,
): PlannedBuilding | null {
  const spriteAt = spritesByCell(sheet)
  const tileAt = (cell: string) => (cell === '.' ? NO_TILE : spriteAt.get(cell))
  const isWhole = (found: readonly (number | undefined)[]): found is number[] => !found.includes(undefined)
  const isThere = (layer: readonly (readonly (number | undefined)[])[]): layer is number[][] => layer.every(isWhole)
  const drawn = tiles.map((drawing) => cellsOf(drawing).map((row) => row.map(tileAt)))
  const inRow = cellsOf(windows.cells).flat().map(tileAt)
  const inTurn = mixed ? cellsOf(mixed).flat().map(tileAt) : []
  if (!drawn.every(isThere) || !isWhole(inRow) || !isWhole(inTurn)) return null
  const parts = colours.map(({ id, cells }) => ({
    id,
    // A colour that lacks a tile is not offered.
    colours: COLOURS[id].flatMap(({ by, down = 0, name }) => {
      const found = cellsOf(cells)
        .flat()
        .map((cell) => tileAt(shifted(cell, by, down)))
      return isWhole(found) ? [{ name, tiles: found }] : []
    }),
  }))
  return {
    plan: {
      ...rest,
      tiles: drawn,
      windows: { tiles: inRow, rows: windows.rows, ...(windows.among ? { among: windows.among } : {}) },
      ...(mixed ? { mixed: inTurn } : {}),
      colours: parts.map(({ id, colours }) => ({ id, tiles: colours.map(({ tiles }) => tiles) })),
    },
    parts: parts.map(({ id, colours }) => ({
      id,
      colours: colours.map(({ name, tiles: [tile] }) => ({ name, tile })),
    })),
  }
}

/** The cells of a room and a cave in every colour, and of the rocks that take turns, with the one cell that stands for them. */
const DRAWN = new Map(
  STARTER_BUILDINGS.filter(({ inside }) => inside).flatMap(({ colours, mixed }) => {
    const inTurn = mixed ? cellsOf(mixed).flat() : []
    return colours.flatMap(({ id, cells }) =>
      cellsOf(cells)
        .flat()
        .flatMap((cell) =>
          COLOURS[id].map(({ by, down = 0 }) => [shifted(cell, by, down), inTurn.includes(cell) ? inTurn[0] : cell]),
        ),
    )
  }) as [string, string][],
)

/** The same for a part of a room or a cave in any of its colours; of other tiles the cell itself. */
export const inDrawnColour = (cell: string): string => DRAWN.get(cell) ?? cell

function shifted(cell: string, by: number, down: number): string {
  const [column, row] = cell.split(',').map(Number)
  return `${column + by},${row + down}`
}
