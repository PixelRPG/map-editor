import { readFileSync } from 'node:fs'

import { describe, expect, it } from '@gjsify/unit'
import { type Drawing, drawingOf, movedBy } from '@pixelrpg/drawing'
import { tornIn } from '@pixelrpg/drawing/torn'
import type { SpriteSetData } from '@pixelrpg/engine'

import { shippedPicture } from '../cast/sheet-pictures.test-data.ts'

const SHEETS = [
  ...['garden', 'forest', 'glasshouse', 'village'].map((name) => `harvest/spritesets/${name}`),
  'blank-starter/spritesets/roguelike',
]

/** Green all of them, and some were offered the wind once. */
const NO_PLANT = [
  'roguelike 391 Green banner',
  'roguelike 393 Small green banner',
  'roguelike 507 Wide green banner',
  'roguelike 535 Cactus',
  'roguelike 592 Cactus',
  'roguelike 616 Green tent',
  'roguelike 1195',
  'roguelike 1512',
  'roguelike 1617',
]

interface Shown {
  readonly name: string
  readonly isMeantToSway: boolean
  readonly drawing: Drawing
}

/** All pictures of a sheet: what is made of several tiles as one. */
function picturesOf(path: string): Shown[] {
  const sheet = JSON.parse(new TextDecoder().decode(readFileSync(`../../games/${path}.json`))) as SpriteSetData
  const { data, width } = shippedPicture(`${path}.png`)
  const { spriteWidth, spriteHeight, spacing = 0, margin = 0, sprites, pieces = [] } = sheet
  const inPiece = ({ col, row }: { col: number; row: number }) =>
    pieces.find((one) => col >= one.col && col < one.col + one.columns && row >= one.row && row < one.row + one.rows)
  return sprites.flatMap((sprite) => {
    const { col, row, columns, rows } = inPiece(sprite) ?? { ...sprite, columns: 1, rows: 1 }
    if (col !== sprite.col || row !== sprite.row) return []
    const size = { width: columns * spriteWidth, height: rows * spriteHeight }
    const pixels = new Uint8Array(size.width * size.height * 4)
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        const fromX = margin + col * (spriteWidth + spacing) + x + Math.floor(x / spriteWidth) * spacing
        const fromY = margin + row * (spriteHeight + spacing) + y + Math.floor(y / spriteHeight) * spacing
        const at = (fromY * width + fromX) * 4
        pixels.set(data.subarray(at, at + 4), (y * size.width + x) * 4)
      }
    }
    const isMeantToSway = !!sprite.moves && 'way' in sprite.moves && sprite.moves.way === 'sways'
    const name = `${path.split('/').at(-1)} ${sprite.id} ${sprite.name ?? ''}`
    return [{ name, isMeantToSway, drawing: drawingOf({ data: pixels, ...size }) }]
  })
}

export default async () => {
  await describe('the pictures of our own games that sway', async () => {
    const pictures = SHEETS.flatMap(picturesOf).map((one) => ({ ...one, movement: movedBy(one.drawing, 'sways') }))

    await it('are never torn', async () => {
      const swaying = pictures.filter(({ movement }) => movement)
      expect(swaying.length > 40).toBe(true)
      const torn = swaying.flatMap(({ name, drawing, movement }) =>
        (movement?.pictures ?? []).flatMap((step, at) =>
          tornIn(drawing, step).map((what) => `${name}, ${at}: ${what}`),
        ),
      )
      expect(torn).toStrictEqual([])
    })

    await it('are plants: no frame, banner, tent or rock, and no cactus as thick as a tree', async () => {
      const offered = pictures.filter(({ name, movement }) => movement && NO_PLANT.includes(name.trim()))
      expect(offered.map(({ name }) => name)).toStrictEqual([])
      const unknown = NO_PLANT.filter((one) => !pictures.some(({ name }) => name.trim() === one))
      expect(unknown).toStrictEqual([])
    })

    await it('sway where the game says so', async () => {
      const meant = pictures.filter(({ isMeantToSway }) => isMeantToSway)
      expect(meant.length > 0).toBe(true)
      expect(meant.filter(({ movement }) => !movement).map(({ name }) => name)).toStrictEqual([])
    })
  })
}
