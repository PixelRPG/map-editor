import { effectiveGameSystems, type MapData } from '@pixelrpg/engine'
import { groundNameAt, SIGNS } from '@pixelrpg/engine/stage'

import { SWIMMING } from '../../services/water-hint.ts'
import { Asked } from '../asked.ts'
import { Refusal } from '../tool.ts'
import { giveBridges, waterBelow } from './bridges.ts'
import { buildingsIn, furnish, housesLaid, tellBuilt } from './buildings.ts'
import { eachOf, Faults, refuse, shown } from './faults.ts'
import { takeAlong } from './gone-houses.ts'
import { edgesSeen } from './grounds.ts'
import { isOnMap, MapCanvas, mapOnData, type Paint, type Tile } from './map-canvas.ts'
import { NOTHING, Palette } from './palette.ts'
import type { ChangeKind, Work } from './work.ts'
import { fromBackToFront, pushedOut, reachesMap, type Stroke } from './strokes.ts'
import { boxAround, lettersWritten, originsIn, tileAsked, tilesOfShape, type WrittenTile } from './written-map.ts'

/** What stands for the same on every map, so nobody can give it another meaning. */
const LEFT_AS_IT_IS: ReadonlySet<string> = new Set([SIGNS.hero, SIGNS.wall, SIGNS.behind, SIGNS.ground, SIGNS.nothing])

/** Grounds and pictures on a map there is, by letters as look_at_place shows them, or by shapes. */
export const paint: ChangeKind = {
  fields: {
    letters: `what a letter of the block is, {"p": "Path", "T": "Tree", "x": "${NOTHING}"}`,
    block:
      '{"at": "row 3 column 4", "rows": ["..pp..", "..pp.."]}. Rows of look_at_place can be sent as they are, with their ' +
      'numbers and without "at", a few letters changed',
    shapes:
      'the same without letters, done before the block: {"Path": "line row 4 column 6 to row 9 column 6", "Pond": ' +
      '["oval row 2-6 column 3-9"], "Tree": "dots row 5 column 3 7"}. Shapes are box, oval, line, polygon and dots, as in "draw"',
    bridge:
      'a ground, "Sand", or a list: one walks on it from now on where it lies on water, on every map. Needs nothing beside it',
  },
  about: [
    'A ground joins its edges by itself. A picture of several tiles goes where its top left tile is marked, or once for each time it fits into the marks; along a row of marks side by side.',
    'Trees of one change may overlap, in any order: what stands lower is in front. One may begin above the map, "dots row -2 column 5", and is cut there.',
    `Left as it is: "${SIGNS.ground}", "${SIGNS.wall}", "${SIGNS.behind}", "${SIGNS.hero}", a blank, and every letter that is not in "letters".`,
    `"${NOTHING}" takes away what stands there, a tree as a whole; where nothing stands, what lies on the ground. On any tile of a house it takes the whole house with its door, its lights, what one reads on it and its area.`,
    'The buildings of a sheet are as big as their box, those of the starter are "House", "Gable house", "Castle", "Market stall", "Room" and "Cave": {"House": "box row 3-7 column 4-10"}, in other colours {"House, blue roof, grey wall": …}. A box for each; of these all but stall and cave come with a door. In a room and a cave one is inside: a floor with walls around it.',
    'A shelf, a window or an arch painted on a wall keeps the wall behind it, so the wall comes first.',
    'Without "block" and "shapes" you hear what the sheets of the map have.',
  ],
  example: { paint: 'village', letters: { c: 'Cobbles' }, block: { at: 'row 20 column 4', rows: ['ccc', 'c.c'] } },
  begin(asked, work) {
    const { draft } = work.names
    const id = work.names.get('map', asked.neededText('paint'), asked.nameOf('paint'))
    const map = draft.maps.find((one) => one.id === id)
    if (!map) return asked.refuse('paint', 'is a map whose file cannot be read')
    const palette = new Palette(map, work.sheets)
    if (!['block', 'shapes', 'bridge'].some((key) => asked.has(key))) {
      return refuse(asked.nameOf('paint'), `expected "block" or "shapes". For "${id}":\n${palette.told()}`)
    }
    const faults = new Faults()
    const letters = faults.try(() => lettersAsked(asked, palette))
    faults.try(() => giveBridges(asked, palette, work))
    const shapes = faults.try(() => shapesAsked(asked, palette, map, draft.notes))
    faults.end()
    const canvas = new MapCanvas(map, work.sheets, draft.mark)
    if (canvas.open('ground').length === 0) {
      asked.refuse('paint', 'is a map whose ground is locked in the maker, or hidden')
    }
    const onto = { asked, canvas, work }
    const written = faults.try(() => strokesOfBlock(letters ?? new Map(), onto)) ?? []
    faults.end()
    const strokes = [...(shapes ?? []), ...written].flatMap((stroke) => strokesFor(stroke, onto))
    const inOrder = fromBackToFront(strokes, canvas)
    for (const { paint: one, tiles } of inOrder) canvas.paint(one, tiles)
    draft.notes.push(...pushedOut(inOrder, canvas))
    if (!effectiveGameSystems(draft.data).some(({ id: on }) => on === SWIMMING)) {
      draft.notes.push(...waterBelow(inOrder, canvas))
    }
    canvas.done()
    // Whoever is put there in the same call stands on what was painted.
    const painted = mapOnData(map, work.sheets)
    work.ground.set(id, painted)
    takeAlong(canvas.gone, { map, resource: painted, work }, housesLaid(inOrder, work))
    furnish(inOrder, { map, painted, work })
    const laid = inOrder.flatMap(({ paint: one, tiles }) => (one.kind === 'terrain' ? tiles : []))
    draft.notes.push(...edgesSeen(map, laid, painted))
    // By then the doors of the call lead somewhere.
    return () => tellBuilt(map, work)
  },
}

interface Onto {
  readonly asked: Asked
  readonly canvas: MapCanvas
  readonly work: Work
}

function lettersAsked(asked: Asked, palette: Palette): Map<string, Paint> {
  const entries = Object.entries(asked.record('letters') ?? {})
  const paints = eachOf(entries, ([letter, name]): [string, Paint] => {
    const at = asked.nameOf(`letters.${letter}`)
    if ([...letter].length !== 1) return refuse(at, 'a letter is one sign')
    if (LEFT_AS_IT_IS.has(letter)) return refuse(at, `"${letter}" leaves a tile as it is. Take another letter`)
    if (name === null) return [letter, palette.find(NOTHING, at)]
    return [
      letter,
      typeof name === 'string' ? palette.find(name, at) : refuse(at, `expected a name, not ${shown(name)}`),
    ]
  })
  return new Map(paints)
}

/** The shapes in the order they were written, for one may lie on the other. */
function shapesAsked(asked: Asked, palette: Palette, map: MapData, notes: string[]): Stroke[] {
  const strokes = eachOf(Object.entries(asked.record('shapes') ?? {}), ([name, shapes]): Stroke[] => {
    const at = asked.nameOf(`shapes.${name}`)
    const words = typeof shapes === 'string' ? [shapes] : shapes
    if (!Array.isArray(words) || !words.every((one) => typeof one === 'string')) {
      return refuse(at, `expected a shape or a list of them, "box row 3-5 column 4-9", not ${shown(shapes)}`)
    }
    const faults = new Faults()
    const one = faults.try(() => palette.find(name, at))
    // Each by itself: of three ponds the one that is off the map is named.
    const isThere = (tile: Tile) => (one ? reachesMap(map, one, tile) : isOnMap(map, tile))
    const marks = words.map((word) => faults.try(() => cutAtEdges(word, { map, isThere }, at, notes)) ?? [])
    faults.end()
    // Two boxes side by side are two houses, and one pond.
    const each = one?.kind === 'building' ? marks : [marks.flat()]
    return each.map((tiles) => ({ paint: one as Paint, tiles }))
  })
  return strokes.flat()
}

const isOtherWayRound = (tiles: readonly Tile[], map: MapData) =>
  tiles.every(({ x, y }) => isOnMap(map, { x: y, y: x }))

/** How large the map is, and whether rows and columns were mixed up. */
function whyNotThere(tiles: readonly Tile[], map: MapData): string {
  const { id, columns, rows, origin } = map
  const [left, top] = [origin?.x ?? 0, origin?.y ?? 0]
  const size = `"${id}" has rows ${top} to ${top + rows - 1} and columns ${left} to ${left + columns - 1}`
  return isOtherWayRound(tiles, map) ? `${size}. Are row and column the other way round?` : size
}

interface Edges {
  readonly map: MapData
  readonly isThere: (tile: Tile) => boolean
}

/** A shape may go over the edge, as a pond does. All of it beyond is a slip. */
function cutAtEdges(shape: string, { map, isThere }: Edges, at: string, notes: string[]): Tile[] {
  const tiles = tilesOfShape(shape)
  const there = tiles.filter(isThere)
  if (there.length === 0) return refuse(at, `"${shape}" lies beyond the map: ${whyNotThere(tiles, map)}`)
  const beyond = tiles.length - there.length
  if (beyond > 0) notes.push(`${beyond} tiles of "${shape}" would be beyond the edge: ${whyNotThere(tiles, map)}.`)
  return there
}

function strokesOfBlock(letters: ReadonlyMap<string, Paint>, onto: Onto): Stroke[] {
  const { asked, canvas, work } = onto
  if (!asked.has('block')) {
    return letters.size === 0 ? [] : asked.refuse('letters', 'are for a "block", which is missing')
  }
  const value = asked.value('block')
  const at = asked.nameOf('block')
  const isBare = typeof value === 'string' || Array.isArray(value)
  const block = new Asked(isBare ? { rows: value } : value, ['at', 'rows'], at)
  const { columns, origin } = canvas.map
  const from = block.has('at') ? tileAsked(block.neededText('at'), block.nameOf('at')) : undefined
  const written = lettersWritten(
    {
      rows: block.texts('rows') ?? block.refuse('rows', 'is missing'),
      from,
      map: { left: origin?.x ?? 0, top: origin?.y ?? 0, columns },
    },
    at,
  )
  const isThere = (tile: WrittenTile) => {
    const one = letters.get(tile.letter)
    return one ? reachesMap(canvas.map, one, tile) : canvas.isOnMap(tile)
  }
  const beyond = written.filter((tile) => tile.letter !== SIGNS.nothing && !isThere(tile))
  if (beyond.length > 0) {
    const [{ x, y }] = beyond
    refuse(
      at,
      `${beyond.length} letters lie beyond the map, the first at row ${y} column ${x}: ${whyNotThere(beyond, canvas.map)}`,
    )
  }
  const byLetter = Map.groupBy(written, ({ letter }) => letter)
  const missing = [...letters.keys()].filter((letter) => !byLetter.has(letter))
  if (missing.length > 0) work.names.draft.notes.push(`Not in the block: ${missing.join(', ')}.`)
  leaveOthers(byLetter, letters, onto)
  // Of a bridge with something on it one is shown a part: where it is already, no second one is meant.
  const isPainted = (one: Paint, { x, y }: Tile) =>
    one.kind === 'piece' && groundNameAt(canvas.resource, x, y) === one.name
  return [...letters].flatMap(([letter, one]) => {
    const tiles = byLetter.get(letter)?.filter((tile) => !isPainted(one, tile)) ?? []
    return tiles.length > 0 ? [{ paint: one, tiles }] : []
  })
}

/**
 * Letters nobody explained are those one was shown, and their tiles stay as
 * they are. One that was put somewhere else is told, for whoever wrote it meant to paint.
 */
function leaveOthers(
  byLetter: ReadonlyMap<string, readonly WrittenTile[]>,
  letters: ReadonlyMap<string, Paint>,
  { asked, canvas, work }: Onto,
): void {
  const others = [...byLetter].filter(([letter]) => !letters.has(letter) && !LEFT_AS_IT_IS.has(letter))
  const taken = new Set(canvas.map.objectPlacements?.map(({ tileX, tileY }) => `${tileX},${tileY}`))
  const strange: string[] = []
  const nobody: string[] = []
  for (const [letter, tiles] of others) {
    // Digits are other heroes, and capitals whoever stands there.
    if (/\d/.test(letter)) continue
    if (letter !== letter.toLowerCase()) {
      if (tiles.some(({ x, y }) => !taken.has(`${x},${y}`))) nobody.push(letter)
      continue
    }
    const grounds = new Set(tiles.map(({ x, y }) => groundNameAt(canvas.resource, x, y) ?? 'ground without a name'))
    if (grounds.size > 1) strange.push(`"${letter}" stands on ${[...grounds].join(' and ')}`)
  }
  if (strange.length > 0) {
    throw new Refusal(`${asked.nameOf('letters')}: say what they are: ${strange.join('; ')}.`)
  }
  if (nobody.length > 0) {
    work.names.draft.notes.push(
      `Nothing was painted for ${nobody.join(', ')}: "letters" does not say what that is, and nobody stands there.`,
    )
  }
}

/** A building is as big as its marks, a picture of several tiles is laid once for each whole one, all else on every tile. */
function strokesFor({ paint: one, tiles }: Stroke, { canvas, work }: Onto): Stroke[] {
  if (one.kind === 'building') return buildingsIn(one, tiles, canvas.map, work.names.draft.notes)
  if (one.kind !== 'piece') return [{ paint: one, tiles }]
  const { columns, rows } = one.piece
  const origins = originsIn(tiles, one.piece)
  const cut = origins.filter(
    ({ x, y }) => !canvas.isOnMap({ x, y }) || !canvas.isOnMap({ x: x + columns - 1, y: y + rows - 1 }),
  )
  if (cut.length > 0) {
    const { left, top } = boxAround(cut)
    const where = cut.length === 1 ? `at ${left},${top}` : `${cut.length} times`
    work.names.draft.notes.push(`${one.name} (${columns}x${rows}) reaches over the edge ${where}.`)
  }
  return [{ paint: one, tiles: origins }]
}
