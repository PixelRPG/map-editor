/**
 * The buildings one makes of the starter's sheet, each as big as somebody wants it
 * (`SheetBuilding` in `packages/engine/src/resource/sheet-building.ts`), drawn here with the cells of
 * the sheet and written into it as tiles by `import-kenney-roguelike.mjs`.
 *
 * Their names and words are plain English. For other languages they are in
 * `apps/maker-gjs/src/services/shipped-building-names.ts`, too.
 */

/** The colours of a part by how many columns, and rows, they are from the one drawn here: most are there four times side by side. */
const COLOURS = {
  wall: [
    ['Sand', 0],
    ['Grey', 7],
    ['Light blue', 14],
    ['Brown', 21],
  ],
  roof: [
    ['Orange', 0],
    ['Sand', -7],
    ['Light blue', 7],
    ['Brown', 14],
  ],
  // A castle begins grey, and has a colour of its own.
  stone: [
    ['Grey', 0],
    ['Sand', -7],
    ['Light blue', 7],
    ['Brown', 14],
  ],
  flag: [
    ['Red', 0],
    ['Turquoise', 0, 3],
    ['Green', 0, 6],
  ],
  awning: [
    ['Orange', 0],
    ['Green', 1],
  ],
  floor: [
    ['Wood', 0],
    ['Brown', -3, -1],
    ['Grey', -2, -1],
    ['Light', -1, -1],
  ],
  rock: [
    ['Grey', 0],
    ['Brown', 0, -2],
    ['Brown with grass', 0, -1],
    ['Grey with grass', 0, 1],
  ],
}

const PART_NAMES = {
  wall: 'Wall',
  roof: 'Roof',
  stone: 'Wall',
  flag: 'Flags',
  awning: 'Cloth',
  floor: 'Floor',
  rock: 'Rocks',
}

const HOUSE = 'House houses building home village'

// The plain middle comes first: it is the picture of the colour.
const WALL = '18,15 17,15 19,15 17,16 18,16 19,16'
const ROOF = '25,22 24,21 25,21 26,21 24,22 26,22 24,23 25,23 26,23'
const STONE = '25,15 24,14 25,14 26,14 24,15 26,15 24,16 25,16 26,16'

/** What rows come in as a house gets taller: a little less than half of them are roof. */
const wallsAndRoof = (wall, roof) => [wall, wall, roof, wall, roof]

/**
 * `tiles` are the drawings from the lowest to the highest: rows of `column,row` in the sheet, a dot for
 * no tile. Only the ridge of a roof is above the hero: the rest stops them, or one would walk through the house.
 */
const DRAWN = [
  {
    id: 'house',
    name: 'House',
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
    windows: { tiles: '44,4', rows: [3] },
    colours: { wall: WALL, roof: ROOF },
  },
  {
    id: 'house-gable',
    name: 'Gable house',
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
    windows: { tiles: '44,4', rows: [4] },
    colours: { wall: WALL, roof: `${ROOF} 20,21 21,21 20,22 21,22 20,23 21,23` },
  },
  {
    id: 'castle',
    name: 'Castle',
    words: 'Castle castles tower towers fortress knight',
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
    windows: { tiles: '45,8', rows: [3], among: [3] },
    colours: { stone: STONE, flag: '51,0' },
  },
  {
    id: 'stall',
    name: 'Market stall',
    words: 'Market stall stalls shop booth sell',
    // Between the cloth and the counter somebody can stand.
    tiles: [
      `10,1 10,0 10,2
       10,3 .    11,3
       11,5 10,4 12,6`,
    ],
    above: 1,
    wider: [1],
    windows: { tiles: '13,4 11,4 12,4', rows: [2], among: [1] },
    colours: { awning: '10,0 10,1 10,2' },
  },
  {
    id: 'room',
    name: 'Room',
    words: 'Room rooms indoors inside walls',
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
    windows: { tiles: '44,4', rows: [1], among: [1, 2, 3] },
    colours: { wall: '18,16 17,16 19,16 16,12 14,12 17,12 15,13 16,13 17,13', floor: '8,3' },
  },
  {
    id: 'cave',
    name: 'Cave',
    words: 'Cave caves cavern',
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
    windows: { tiles: '17,7', rows: [1], among: [1, 2, 3] },
    mixed: '54,21 55,21 56,21',
    colours: { stone: '24,19 23,19 25,19 23,20 24,20 25,20', rock: '54,21 55,21 56,21' },
  },
]

/** The buildings as the sheet has them; `columns` = how many tiles stand side by side on it. */
export function buildingsFor(columns) {
  const tileAt = (cell, by = 0, down = 0) => {
    if (cell === '.') return -1
    const [column, row] = cell.split(',').map(Number)
    return (row + down) * columns + column + by
  }
  const inRow = (cells, by, down) => cells.split(' ').map((cell) => tileAt(cell, by, down))
  const drawing = (rows) => rows.split('\n').map((row) => inRow(row.trim().replace(/ +/g, ' ')))
  return DRAWN.map(({ tiles, windows, mixed, colours, ...rest }) => ({
    ...rest,
    tiles: tiles.map(drawing),
    windows: { ...windows, tiles: inRow(windows.tiles) },
    ...(mixed && { mixed: inRow(mixed) }),
    colours: Object.entries(colours).map(([id, cells]) => ({
      id,
      name: PART_NAMES[id],
      names: COLOURS[id].map(([name]) => name),
      tiles: COLOURS[id].map(([, by, down]) => inRow(cells, by, down)),
    })),
  }))
}
