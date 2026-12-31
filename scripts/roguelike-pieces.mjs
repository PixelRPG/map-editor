/**
 * What is one picture over several cells of Kenney's Roguelike sheet, looked at
 * one by one: `[name, col, row, columns, rows, above]`. A tap in the editor takes
 * all of it. Left out is what repeats (rugs, rails, counters): the ground brushes
 * or a drag lay those in any size. The last number, where there is one, says how
 * many rows from the top one can walk behind. Walls have none: whoever built a
 * house has the way between its wall and its roof closed.
 *
 * Every tile of a piece gets its name, and no two pieces share one: the
 * assistant paints by it, and people find it in the search. For other languages
 * the names are in `packages/gjs/src/widgets/editor/shipped-picture-names.ts`, too.
 */

/** Doors of two cells stand beside each other in six looks, the open ones in the first four. */
const DOORS = ['Round wooden', 'Wooden', 'Round framed', 'Framed', 'Round grey', 'Grey']
/** The houses come in four colours, seven columns apart. */
const HOUSES = ['Beige', 'Grey', 'White', 'Brown']
/** Banners hang below each other, three rows for each colour. */
const BANNERS = ['Red', 'Teal', 'Green']

const NAMED_PIECES = [
  ['Tree', 13, 10, 1, 2, 1],
  ['Autumn tree', 14, 10, 1, 2, 1],
  ['Dark tree', 15, 10, 1, 2, 1],
  ['Fir', 16, 10, 1, 2, 1],
  ['Autumn fir', 17, 10, 1, 2, 1],
  ['Dark fir', 18, 10, 1, 2, 1],
  ['Apple tree', 23, 10, 1, 2, 1],
  ['Bare tree', 27, 9, 1, 2, 1],
  ['Hedge', 19, 10, 3, 1],
  ['Dark hedge', 19, 11, 3, 1],
  ...DOORS.map((look, i) => [`${look} double door`, 28 + 2 * i, 5, 2, 1]),
  ...DOORS.map((look, i) => [`${look} double door with slits`, 28 + 2 * i, 6, 2, 1]),
  ...DOORS.map((look, i) => [`Barred ${look.toLowerCase()} double door`, 28 + 2 * i, 7, 2, 1]),
  ...DOORS.slice(0, 4).map((look, i) => [`Open ${look.toLowerCase()} double door`, 28 + 2 * i, 8, 2, 1]),
  ['Wardrobe', 28, 3, 1, 2, 1],
  ['Dressing table', 29, 3, 1, 2, 1],
  ['Dressing table with a drawer', 30, 3, 1, 2, 1],
  ['Cupboard', 26, 5, 1, 2, 1],
  ['Standing mirror', 25, 7, 1, 2, 1],
  ['Hanging signs', 17, 0, 2, 1],
  ['Fruit stall', 15, 6, 3, 1],
  ['Tall window', 44, 2, 1, 2, 1],
  ['Tall window with orange curtains', 45, 2, 1, 2, 1],
  ['Tall window with green curtains', 46, 2, 1, 2, 1],
  ['Tall window with teal curtains', 47, 2, 1, 2, 1],
  ['Orange curtain', 54, 0, 1, 2],
  ['Green curtain', 55, 0, 1, 2],
  ['Teal curtain', 56, 0, 1, 2],
  ...BANNERS.flatMap((colour, i) => [
    [`${colour} banner`, 49, 3 * i, 1, 3],
    [`${colour} banner with an emblem`, 50, 3 * i, 1, 3],
  ]),
  ...BANNERS.map((colour, i) => [`Wide ${colour.toLowerCase()} banner`, 51, 3 * i + 2, 3, 1]),
  ['Wide chest', 38, 9, 2, 1],
  ['Wide round chest', 39, 10, 2, 1],
  ['Wide open chest', 39, 11, 2, 1],
  ['Green tent', 46, 10, 2, 2, 1],
  ['White tent', 48, 10, 2, 2, 1],
  ['Statue', 50, 10, 1, 2, 1],
  ['Tall fireplace', 54, 9, 1, 2],
  ['Tall fireplace with other flames', 55, 9, 1, 2],
  ['Wide bookshelf', 46, 12, 4, 1],
  ['Wide empty shelf', 46, 13, 4, 1],
  ['Wide full bookshelf', 46, 14, 4, 1],
  ['Drying rack', 51, 12, 2, 1],
  ['Drying rack with fish', 51, 13, 2, 1],
  ['Drying rack with a net', 51, 14, 2, 1],
  ['Turntable', 41, 18, 2, 2],
  ...HOUSES.flatMap((colour, i) => [
    [`${colour} stone slab`, 16 + 7 * i, 12, 2, 2],
    [`${colour} castle wall`, 17 + 7 * i, 14, 3, 2],
    [`${colour} archway`, 17 + 7 * i, 16, 3, 2, 1],
    [`Cracked ${colour.toLowerCase()} wall`, 16 + 7 * i, 19, 3, 2],
    [`Cracked ${colour.toLowerCase()} pillar`, 14 + 7 * i, 19, 1, 2, 1],
    [`${colour} pointed roof`, 13 + 7 * i, 21, 2, 3, 1],
    [`${colour} flat roof`, 17 + 7 * i, 21, 3, 3, 1],
  ]),
]

/** The pieces, as the import and the sheet have them. */
export const PIECES = NAMED_PIECES.map(([name, col, row, columns, rows, above]) => ({
  name,
  piece: { col, row, columns, rows, ...(above && { above }) },
}))
