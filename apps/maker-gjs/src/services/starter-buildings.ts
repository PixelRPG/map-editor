/**
 * The houses of the starter's sheet, each as big as somebody wants it
 * (`BuildingPlan` in the engine). They are in the app and not in the sheet, so
 * games with an older copy of the sheet have them too.
 */

import { type BuildingPlan, N_, NO_TILE, type SpriteSetData } from '@pixelrpg/engine'
import { cellsOf, spritesByCell } from './starter-cells.ts'

export interface StarterBuilding extends Omit<BuildingPlan, 'tiles' | 'windows' | 'colours'> {
  /** To be translated by whoever shows it, like {@link words}. */
  readonly name: string
  /** What somebody types to find it. */
  readonly words: string
  /** From the lowest to the highest: rows of `column,row` in the starter's sheet, a dot for no tile. */
  readonly tiles: readonly string[]
  readonly windows: { readonly cell: string; readonly rows: readonly number[] }
  /** The cells of a part in the colour of the drawing. */
  readonly colours: readonly { readonly id: BuildingPart; readonly cells: string }[]
}

/** A part of a building that has a colour of its own. */
export type BuildingPart = 'wall' | 'roof'

/** What a part is called beside its colours. */
export const PART_NAMES: Readonly<Record<BuildingPart, string>> = {
  // Translators: a part of a house, above the colours it can have.
  wall: N_('Wall'),
  // Translators: a part of a house, above the colours it can have.
  roof: N_('Roof'),
}

const [SAND, GREY, BLUE, BROWN, ORANGE] = [N_('Sand'), N_('Grey'), N_('Light blue'), N_('Brown'), N_('Orange')]

interface Colour {
  /** How many columns of the sheet it is from the one drawn here: all parts are there four times side by side. */
  readonly by: number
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
}

// Translators: words somebody may type to find a ready-made house, as many as you like, with spaces between them. The first word is shown as an example.
const HOUSE = N_('House houses building home village')

// The plain middle comes first: it is the picture of the colour.
const WALL = '18,15 17,15 19,15 17,16 18,16 19,16'
const ROOF = '25,22 24,21 25,21 26,21 24,22 26,22 24,23 25,23 26,23'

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
    windows: { cell: '44,4', rows: [3] },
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
    windows: { cell: '44,4', rows: [4] },
    colours: [
      { id: 'wall', cells: WALL },
      { id: 'roof', cells: `${ROOF} 20,21 21,21 20,22 21,22 20,23 21,23` },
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
  { name: _name, words: _words, tiles, windows, colours, ...rest }: StarterBuilding,
  sheet: SpriteSetData,
): PlannedBuilding | null {
  const spriteAt = spritesByCell(sheet)
  const tileAt = (cell: string) => (cell === '.' ? NO_TILE : spriteAt.get(cell))
  const isWhole = (found: readonly (number | undefined)[]): found is number[] => !found.includes(undefined)
  const isThere = (layer: readonly (readonly (number | undefined)[])[]): layer is number[][] => layer.every(isWhole)
  const drawn = tiles.map((drawing) => cellsOf(drawing).map((row) => row.map(tileAt)))
  const window = spriteAt.get(windows.cell)
  if (!drawn.every(isThere) || window === undefined) return null
  const parts = colours.map(({ id, cells }) => ({
    id,
    // A colour that lacks a tile is not offered.
    colours: COLOURS[id].flatMap(({ by, name }) => {
      const found = cellsOf(cells)
        .flat()
        .map((cell) => tileAt(shifted(cell, by)))
      return isWhole(found) ? [{ name, tiles: found }] : []
    }),
  }))
  return {
    plan: {
      ...rest,
      tiles: drawn,
      windows: { tile: window, rows: windows.rows },
      colours: parts.map(({ id, colours }) => ({ id, tiles: colours.map(({ tiles }) => tiles) })),
    },
    parts: parts.map(({ id, colours }) => ({
      id,
      colours: colours.map(({ name, tiles: [tile] }) => ({ name, tile })),
    })),
  }
}

function shifted(cell: string, by: number): string {
  const [column, row] = cell.split(',').map(Number)
  return `${column + by},${row}`
}
