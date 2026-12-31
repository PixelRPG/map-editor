import { describe, expect, it } from '@gjsify/unit'
import type { MapData } from '@pixelrpg/engine'

import { levelFor, MapPieces, PIECE_EDGE } from './map-pieces.ts'
import { type Raster, SheetSprites } from './map-pieces.sheet.ts'

const grey = (level: number, alpha = 255) => ((alpha << 24) | (level << 16) | (level << 8) | level) >>> 0

/** A sheet of `count` tiles side by side, tile n painted all over with `colour(n, x, y)`. */
function sheet(count: number, tile: number, colour: (n: number, x: number, y: number) => number): SheetSprites {
  const width = count * tile
  const pixels = new Uint32Array(width * tile).map((_pixel, i) => {
    const x = i % width
    return colour(Math.floor(x / tile), x % tile, Math.floor(i / width))
  })
  const places = Array.from({ length: count }, (_, n) => ({ x: n * tile, y: 0, width: tile, height: tile }))
  return new SheetSprites({ pixels, stride: width, width, height: tile }, places)
}

type Tile = { x: number; y: number; spriteId: number; spriteSetId: string }

function makeMap(columns: number, rows: number, spriteAt: (x: number, y: number) => number, tile = 16): MapData {
  const sprites = Array.from({ length: columns * rows }, (_, i) => {
    const [x, y] = [i % columns, Math.floor(i / columns)]
    return { x, y, spriteId: spriteAt(x, y), spriteSetId: 's' }
  })
  const layers = [{ id: 'ground', name: 'Ground', visible: true, sprites }]
  return { id: 'm', columns, rows, tileWidth: tile, tileHeight: tile, layers } as unknown as MapData
}

function finish<T>(work: Generator<void, T>): { value: T; pauses: number } {
  for (let pauses = 0; ; pauses++) {
    const step = work.next()
    if (step.done) return { value: step.value, pauses }
  }
}

const gather = (map: MapData, sprites: SheetSprites, ground = 0) =>
  finish(MapPieces.of(map, new Map([['s', sprites]]), ground)).value

const everySlot = (pieces: MapPieces, level: number) =>
  pieces.slotsIn(level, { x: 0, y: 0, w: pieces.width, h: pieces.height })

/** The whole map at one level, put together from its pieces. */
function whole(pieces: MapPieces, level: number): Raster {
  const [width, height] = [pieces.width, pieces.height].map((length) => Math.round(length / (1 << level)))
  const pixels = new Uint32Array(width * height)
  for (const slot of everySlot(pieces, level)) {
    const { x, y } = pieces.partOf(slot)
    const piece = finish(pieces.paint(slot)).value
    const [left, top] = [x / (1 << level), y / (1 << level)]
    for (let row = 0; row < piece.height; row++) {
      pixels.set(piece.pixels.subarray(row * piece.width, (row + 1) * piece.width), (top + row) * width + left)
    }
  }
  return { pixels, width, height, isOpaque: pixels.every((pixel) => pixel >>> 24 === 255) }
}

const allKeys = (pieces: MapPieces) =>
  Array.from({ length: pieces.coarsest + 1 }, (_, level) => everySlot(pieces, level).map((slot) => pieces.keyOf(slot)))

export default async () => {
  await describe('MapPieces', async () => {
    await it('paints a map in its own size, pixel for pixel, over the edges of its pieces', async () => {
      const colour = (n: number, x: number, y: number) => grey(n * 40 + x + y)
      const spriteAt = (x: number, y: number) => (x * 7 + y * 3) % 5
      const { pixels, width, isOpaque } = whole(gather(makeMap(40, 20, spriteAt), sheet(5, 16, colour)), 0)
      const wrong = pixels.filter((pixel, i) => {
        const [x, y] = [i % width, Math.floor(i / width)]
        return pixel !== colour(spriteAt(x >> 4, y >> 4), x & 15, y & 15)
      })
      expect([pixels.length, wrong.length, isOpaque]).toStrictEqual([640 * 320, 0, true])
    })

    await it('makes each pixel of a coarser level the mean of what it covers', async () => {
      // A chessboard of single pixels: leaving pixels out would give black or white.
      const pieces = gather(
        makeMap(40, 20, () => 0),
        sheet(1, 16, (_n, x, y) => grey((x + y) % 2 ? 200 : 100)),
      )
      for (const level of [1, 2]) {
        const { pixels, width, height } = whole(pieces, level)
        expect([width, height]).toStrictEqual([640 >> level, 320 >> level])
        expect(pixels.every((pixel) => pixel === grey(150))).toBe(true)
      }
    })

    await it('has no hole at any level, also where a tile is no whole number of pixels', async () => {
      for (const tile of [15, 16, 24, 7]) {
        const pieces = gather(
          makeMap(83, 45, () => 0, tile),
          sheet(1, tile, () => grey(80)),
        )
        for (let level = 0; level <= pieces.coarsest; level++) {
          expect(whole(pieces, level).pixels.every((pixel) => pixel === grey(80))).toBe(true)
        }
      }
    })

    await it('ends at a level that shows the whole map in a few pieces, and every tile of it', async () => {
      const coarsest = (columns: number, rows: number, tile: number) => {
        const pieces = gather(
          makeMap(columns, rows, () => 0, tile),
          sheet(1, tile, () => grey(80)),
        )
        return [pieces.coarsest, everySlot(pieces, pieces.coarsest).length]
      }
      expect(coarsest(16, 12, 16)).toStrictEqual([0, 1])
      expect(coarsest(40, 20, 16)).toStrictEqual([2, 1])
      expect(coarsest(176, 148, 16)).toStrictEqual([4, 1])
      // One pixel a tile is the least.
      expect(coarsest(500, 400, 16)).toStrictEqual([4, 4])
      // Small tiles, or a huge map, would else be hundreds of pieces that are always kept.
      expect(coarsest(1500, 1500, 1)).toStrictEqual([1, 9])
    })

    await it('names only those pieces anew that were touched, and the old ones again after Undo', async () => {
      const sprites = sheet(5, 16, (n) => grey(n * 40))
      const map = makeMap(64, 48, (x, y) => (x + y) % 4)
      const before = allKeys(gather(map, sprites))
      const tile = (map.layers[0].sprites as unknown as Tile[]).find(({ x, y }) => x === 20 && y === 40) as Tile
      const old = tile.spriteId
      tile.spriteId = 4
      const after = allKeys(gather(map, sprites))
      const changed = after.map((keys, level) => keys.flatMap((key, i) => (key === before[level][i] ? [] : [i])))
      // 4 × 3 pieces, then 2 × 2, then one.
      expect(changed).toStrictEqual([[9], [2], [0]])
      tile.spriteId = old
      expect(allKeys(gather(map, sprites))).toStrictEqual(before)
    })

    await it('names a piece anew when two tiles on one place are drawn the other way round', async () => {
      const sprites = sheet(2, 16, (n) => grey(n * 40, 100))
      const map = (first: number, second: number) => {
        const data = makeMap(1, 1, () => first)
        ;(data.layers[0].sprites as unknown as Tile[]).push({ x: 0, y: 0, spriteId: second, spriteSetId: 's' })
        return data
      }
      expect(allKeys(gather(map(0, 1), sprites))).not.toStrictEqual(allKeys(gather(map(1, 0), sprites)))
    })

    await it('keeps its names for a sheet that was read anew, and not for one somebody drew on', async () => {
      const map = makeMap(32, 16, (x) => (x < 16 ? 0 : 1))
      const keys = (second: number) =>
        allKeys(
          gather(
            map,
            sheet(2, 16, (n) => grey(n === 0 ? 10 : second)),
          ),
        )[0]
      expect(keys(50)).toStrictEqual(keys(50))
      const [left, right] = keys(50)
      const drawnOn = keys(51)
      expect([drawnOn[0] === left, drawnOn[1] === right]).toStrictEqual([true, false])
    })

    await it('leaves out hidden layers and tiles beyond the edge, and begins where the map does', async () => {
      const map = makeMap(4, 4, () => 0)
      const hidden = {
        ...map.layers[0],
        id: 'h',
        visible: false,
        sprites: [{ x: 0, y: 0, spriteId: 1, spriteSetId: 's' }],
      }
      const beyond = { ...map.layers[0], id: 'b', sprites: [{ x: 4, y: 0, spriteId: 1, spriteSetId: 's' }] }
      Object.assign(map, { layers: [map.layers[0], hidden, beyond], origin: { x: -1, y: -2 } })
      const { pixels, width } = whole(
        gather(
          map,
          sheet(2, 16, (n) => grey(90 + n)),
          grey(3),
        ),
        0,
      )
      const at = (column: number, row: number) => pixels[row * 16 * width + column * 16]
      expect([at(0, 0), at(1, 1), at(1, 2), at(3, 3)]).toStrictEqual([grey(3), grey(3), grey(90), grey(90)])
      expect(pixels.includes(grey(91))).toBe(false)
    })

    await it('lets the ground and the layer below shine through, and says so', async () => {
      const half = sheet(2, 16, (n) => (n === 0 ? grey(100) : grey(50, 128)))
      const map = makeMap(2, 1, (x) => x)
      ;(map.layers[0].sprites as unknown as Tile[]).unshift({ x: 1, y: 0, spriteId: 0, spriteSetId: 's' })
      const over = whole(gather(map, half), 0)
      expect([over.pixels[0], over.pixels[16], over.isOpaque]).toStrictEqual([grey(100), grey(100), true])
      const bare = whole(
        gather(
          makeMap(1, 1, () => 1),
          half,
        ),
        0,
      )
      expect([bare.pixels[0], bare.isOpaque]).toStrictEqual([grey(50, 128), false])
    })

    await it('draws nothing for a sprite its sheet does not have', async () => {
      const { pixels } = whole(
        gather(
          makeMap(2, 1, (x) => x * 9),
          sheet(1, 16, () => grey(90)),
        ),
        0,
      )
      expect([pixels[0], pixels[16]]).toStrictEqual([grey(90), 0])
    })

    await it('refuses a map or a tile of an impossible size instead of filling the memory', async () => {
      const refused = [{ columns: 1e9 }, { rows: 0.5 }, { tileWidth: 1e9 }, { columns: 8000, tileWidth: 1000 }].map(
        (change) => {
          try {
            gather(
              { ...makeMap(1, 1, () => 0), ...change } as MapData,
              sheet(1, 16, () => grey(90)),
            )
            return false
          } catch (error) {
            return error instanceof RangeError
          }
        },
      )
      expect(refused).toStrictEqual([true, true, true, true])
      const pixels = { pixels: new Uint32Array(1), stride: 1, width: 1, height: 1 }
      expect(new SheetSprites(pixels, [{ x: 0, y: 0, width: 1e6, height: 1e6 }]).get(0)).toBe(null)
      expect(new SheetSprites(pixels, [{ x: 1, y: 0, width: 16, height: 16 }]).get(0)).toBe(null)
    })

    await it('pauses again and again, while it gathers and while it paints', async () => {
      const map = makeMap(100, 100, () => 0)
      const { value, pauses } = finish(MapPieces.of(map, new Map([['s', sheet(1, 16, () => grey(90))]]), 0))
      expect(pauses).toBe(10)
      const [slot] = everySlot(value, value.coarsest)
      const cell = PIECE_EDGE / 16
      expect(finish(value.paint(slot)).pauses).toBe(Math.ceil(100 / cell) ** 2)
      // Two thousand tiles on one place.
      const pile = makeMap(1, 1, () => 0)
      Object.assign(pile.layers[0], { sprites: Array.from({ length: 2000 }, () => pile.layers[0].sprites?.[0]) })
      const crowded = gather(
        pile,
        sheet(1, 16, () => grey(90)),
      )
      expect(finish(crowded.paint({ level: 0, column: 0, row: 0 })).pauses).toBe(4)
    })

    await it('finds the pieces one sees', async () => {
      const pieces = gather(
        makeMap(64, 48, () => 0),
        sheet(1, 16, () => grey(80)),
      )
      const slots = pieces.slotsIn(0, { x: 250, y: 256, w: 20, h: 256 })
      expect(slots.map(({ column, row }) => [column, row])).toStrictEqual([
        [0, 1],
        [1, 1],
      ])
    })
  })

  await describe('levelFor', async () => {
    await it('is never coarser than the screen, and no finer than needed', async () => {
      const levels = [4, 1, 0.99, 0.51, 0.5, 0.26, 0.25, 0.1, 0.001].map((scale) => levelFor(scale, 4))
      expect(levels).toStrictEqual([0, 0, 0, 0, 1, 1, 2, 3, 4])
    })
  })
}
