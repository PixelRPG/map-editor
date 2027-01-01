/** A picture that moves by itself: on the ground, as a thing, and how much of it is drawn. */

import { describe, expect, it } from '@gjsify/unit'
import {
  type ExcaliburGraphicsContext,
  ExcaliburGraphicsContext2DCanvas,
  type Graphic,
  type ImageSource,
  Sprite,
  type TileMap,
} from 'excalibur'

import { BakedChunksComponent } from '../components/baked-chunks.component.ts'
import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { createSprites, createSpriteSheet, withMovement } from '../resource/spriteset-graphics.ts'
import { buildPlaneTileMaps, collectInitialSprites } from '../resource/tilemap-builder.ts'
import type { MapData, SpriteSetData } from '../types/index.ts'
import { drawBakedChunks } from './baked-chunks.ts'
import { setInitialSprites } from './map-editor-shadow.service.ts'
import { MovingSprite } from './moving-sprite.ts'
import { untilNextPicture } from './next-picture.ts'
import { pictureClockOf } from './picture-clock.ts'
import { ReadySteps } from './ready-steps.ts'
import { refreshAllTileGraphics } from './tile-graphics.manager.ts'

/** The ground is baked into a canvas; the Node leg has none, so it skips that. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const GRASS = 0
const FLOWER = 1
const steps = (...ids: number[]) => ids.map((spriteId) => ({ spriteId, duration: 250 }))

/** Grass, a flower and the two other steps of it, in one row. */
const sheetOf = (moves?: unknown, more: Partial<SpriteSetData> = {}) =>
  ({
    version: '1.0.0',
    id: 'garden',
    name: 'Garden',
    image: { id: 'i', path: 'garden.png', type: 'image' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 4,
    rows: 1,
    sprites: [0, 1, 2, 3].map((id) => ({ id, col: id, row: 0, ...(id === FLOWER && moves ? { moves } : {}) })),
    ...more,
  }) as SpriteSetData

const WIND = { frames: steps(1, 2, 1, 3), neighbours: 'wind' }

/** As much of a loaded picture as cutting sprites out of it asks for; what is on it does not matter. */
function spritesOf(data: SpriteSetData): Record<number, Sprite> {
  const size = { width: 64, height: 16 }
  const picture = DOM_AVAILABLE ? Object.assign(document.createElement('canvas'), size) : size
  const image = { ...size, image: picture, isLoaded: true, ready: new Promise(() => {}) } as unknown as ImageSource
  return withMovement(data, createSprites(data, new Map([['i', createSpriteSheet(image, data)]])), new ReadySteps())
}

/** Writes down what is drawn: which picture of the sheet, and where. */
function pencil() {
  const drawn: { sprite: number; x: number; y: number }[] = []
  let at = { x: 0, y: 0 }
  const kept: (typeof at)[] = []
  const ctx = {
    opacity: 1,
    save: () => kept.push(at),
    restore: () => {
      at = kept.pop() ?? at
    },
    translate: (x: number, y: number) => {
      at = { x: at.x + x, y: at.y + y }
    },
    multiply() {},
    scale() {},
    drawRectangle() {},
    drawImage: (_image: unknown, left: number, ...rest: number[]) => {
      // A chunk is a picture of its own, larger than any tile.
      if (rest[1] === 16) drawn.push({ sprite: left / 16, x: at.x, y: at.y })
    },
  } as unknown as ExcaliburGraphicsContext
  const take = () => drawn.splice(0)
  return { ctx, take, clock: pictureClockOf(ctx) }
}

/** A map of 20 by 20 with a flower on all its grass, as it is drawn for a screen of that many tiles. */
function meadow(sheet: SpriteSetData) {
  const cells = Array.from({ length: 400 }, (_, i) => ({ x: i % 20, y: Math.floor(i / 20), spriteSetId: 'garden' }))
  const layer = (id: string, spriteId: number) => ({
    id,
    plane: 'ground',
    visible: true,
    sprites: cells.map((cell) => ({ ...cell, spriteId })),
  })
  const size = { columns: 20, rows: 20, tileWidth: 16, tileHeight: 16 }
  const data = { id: 'm', name: 'M', ...size, layers: [layer('grass', GRASS), layer('flowers', FLOWER)] }
  const planes = buildPlaneTileMaps(data as unknown as MapData)
  const ground = planes.get('ground') as TileMap
  const shadow = new MapEditorComponent()
  const initial = collectInitialSprites(data as unknown as MapData, planes, () => ({ solid: false }))
  setInitialSprites(shadow, initial.get('ground') ?? new Map())
  ground.addComponent(shadow)
  const set = { sprites: spritesOf(sheet), animations: {} }
  refreshAllTileGraphics(ground, { mapData: data, getSpriteSetResource: () => set } as unknown as MapResource)
  const baked = ground.get(BakedChunksComponent)
  baked.budgetMs = Number.POSITIVE_INFINITY
  const draw = (ctx: ExcaliburGraphicsContext, zoom = 1, tiles = 20) => {
    const edge = tiles * 16
    const screen = {
      getWorldBounds: () => ({ left: 0, top: 0, right: edge, bottom: edge }),
      resolution: { width: edge * zoom },
      pixelRatio: 1,
    }
    Object.assign(ground, { _engine: { screen } })
    drawBakedChunks(ground, baked, ctx, 16)
  }
  return { ground, draw }
}

export default async () => {
  await describe('a picture that moves', async () => {
    await it('is the one that stands still for whoever looks into it', async () => {
      const flower = spritesOf(sheetOf(WIND))[FLOWER]
      expect(flower instanceof MovingSprite && flower instanceof Sprite).toBe(true)
      expect([flower.sourceView.x, flower.width, flower.height]).toStrictEqual([16, 16, 16])
      expect(flower.clone() instanceof MovingSprite).toBe(true)
      expect(spritesOf(sheetOf(WIND))[GRASS] instanceof MovingSprite).toBe(false)
    })

    await it('shows its steps by the clock of the screen, and itself where no motion is wanted', async () => {
      const { ctx, take, clock } = pencil()
      const flower = spritesOf(sheetOf({ frames: steps(1, 2, 1, 3), neighbours: 'together' }))[FLOWER]
      for (const ms of [0, 250, 500, 750, 1000]) {
        clock.ms = ms
        flower.draw(ctx, 32, 16)
      }
      expect(take().map(({ sprite }) => sprite)).toStrictEqual([1, 2, 1, 3, 1])
      Object.assign(clock, { ms: 250, isStill: true })
      flower.draw(ctx, 32, 16)
      expect(take()).toStrictEqual([{ sprite: 1, x: 32, y: 16 }])
      const scene = { world: { entities: [] } }
      expect(untilNextPicture(scene as never)).toBe(Number.POSITIVE_INFINITY)
    })

    await it('stays at its step where a thing is carried away from its cell', async () => {
      const { ctx, take } = pencil()
      const flower = spritesOf(sheetOf(WIND))[FLOWER] as MovingSprite
      flower.cell = { x: 1, y: 0 }
      for (const x of [0, 16, 32, 48]) flower.clone().draw(ctx, x, 0)
      expect(take().map(({ sprite }) => sprite)).toStrictEqual([3, 3, 3, 3])
    })

    await it('leaves out steps that are not on the sheet, and stands still without any', async () => {
      const { ctx, take, clock } = pencil()
      const flower = spritesOf(sheetOf({ frames: steps(1, 9, 3), neighbours: 'together' }))[FLOWER]
      for (const ms of [0, 250, 500]) {
        clock.ms = ms
        flower.draw(ctx, 0, 0)
      }
      expect(take().map(({ sprite }) => sprite)).toStrictEqual([1, 3, 1])
      const endless = Array.from({ length: 65 }, () => 2)
      for (const moves of [
        { frames: steps(...endless) },
        { frames: steps(9) },
        { frames: [] },
        { frames: 'soon' },
        'wildly',
        7,
        { dances: true },
      ]) {
        const still = spritesOf(sheetOf(moves))[FLOWER]
        expect([still instanceof Sprite, still instanceof MovingSprite]).toStrictEqual([true, false])
      }
    })

    if (!DOM_AVAILABLE) return

    await it('shows a mirrored step in the same place, the other way round', async () => {
      const canvas = document.createElement('canvas')
      Object.assign(canvas, { width: 48, height: 16 })
      const ctx = new ExcaliburGraphicsContext2DCanvas({ canvasElement: canvas, enableTransparency: true })
      const moves = { frames: [{ spriteId: 2, duration: 250, mirrored: true }], neighbours: 'together' }
      const flower = spritesOf(sheetOf(moves))[FLOWER]
      const picture = (flower.image.image as unknown as HTMLCanvasElement).getContext('2d')
      // A red edge on the left of the step.
      if (picture) picture.fillStyle = '#ff0000'
      picture?.fillRect(32, 0, 4, 16)
      flower.draw(ctx, 16, 0)
      const { data } = canvas.getContext('2d')?.getImageData(0, 8, 48, 1) ?? { data: [] }
      const red = Array.from({ length: 48 }, (_, x) => x).filter((x) => data[x * 4] === 255 && data[x * 4 + 3] === 255)
      expect(red).toStrictEqual([28, 29, 30, 31])
    })

    await it('is one object for a meadow, over grass that is drawn once', async () => {
      const { ground, draw } = meadow(sheetOf(WIND))
      const shown = new Set<Graphic>(ground.tiles.map((tile) => tile.getGraphics()[1]))
      expect(shown.size).toBe(1)
      const { ctx, take, clock } = pencil()
      draw(ctx)
      const first = take()
      // No picture of the grass is among them, and a neighbour is a step behind.
      expect([first.length, first.filter(({ sprite }) => sprite === GRASS).length]).toStrictEqual([400, 0])
      expect(first.slice(0, 5).map(({ sprite }) => sprite)).toStrictEqual([1, 3, 1, 2, 1])
      clock.ms = 250
      draw(ctx)
      expect(
        take()
          .slice(0, 5)
          .map(({ sprite }) => sprite),
      ).toStrictEqual([2, 1, 3, 1, 2])
    })

    await it('is not drawn beyond the edge of the screen, and stands still from afar', async () => {
      const { ground, draw } = meadow(sheetOf(WIND))
      const { ctx, take, clock } = pencil()
      draw(ctx, 1, 10)
      // One row and one column more, which touch the edge.
      expect(take().length).toBe(121)
      const scene = { world: { entities: [ground] }, engine: { graphicsContext: ctx } }
      clock.ms = 100
      expect(untilNextPicture(scene as never)).toBe(150)
      clock.isStill = true
      expect(untilNextPicture(scene as never)).toBe(Number.POSITIVE_INFINITY)
      clock.isStill = false
      draw(ctx, 0.5)
      expect(take()).toStrictEqual([])
      expect(untilNextPicture(scene as never)).toBe(Number.POSITIVE_INFINITY)
    })
  })
}
