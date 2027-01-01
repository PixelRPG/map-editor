/** Pictures that move in a ready-made way: their steps are on no sheet. */

import { describe, expect, it } from '@gjsify/unit'
import { type ExcaliburGraphicsContext, ImageFiltering, type ImageSource, Sprite } from 'excalibur'

import { createSprites, createSpriteSheet, withMovement } from '../resource/spriteset-graphics.ts'
import type { SpriteDataSet, SpriteSetData } from '../types/index.ts'
import { MovingSprite } from './moving-sprite.ts'
import { pictureClockOf } from './picture-clock.ts'
import { ReadySteps } from './ready-steps.ts'

/** The steps are drawn into a canvas; the Node leg has none. */
const DOM_AVAILABLE = typeof document !== 'undefined'

const COLOURS: Readonly<Record<string, string>> = { o: '#4a2a14', y: '#f6c430', g: '#3f9d3f', s: '#8a8f9c' }

/** A flower of three tiles: its head moves in the wind, and the foot of its stem does not. */
const FLOWER = [
  '................',
  '......ooooo.....',
  '.....oyyyyyo....',
  '.....oyyyyyo....',
  '.....oyyyyyo....',
  '......ooooo.....',
  ...Array.from({ length: 42 }, () => '........g.......'),
]
const STONE = Array.from({ length: 16 }, (_, y) => (y < 4 || y > 12 ? '.'.repeat(16) : '...ssssssssss...'))

const WIND: SpriteDataSet['moves'] = { way: 'sways' }
const GLINT: SpriteDataSet['moves'] = { way: 'glitters' }

/** The flower on the left, its three tiles below each other, and a stone on the right. */
function sheetOf(moves: unknown, pieces: SpriteSetData['pieces'] = [{ col: 0, row: 0, columns: 1, rows: 3 }]) {
  const sprites = [0, 1, 2, 3, 4, 5].map((id) => ({ id, col: id % 2, row: id >> 1 }))
  return {
    version: '1.0.0',
    id: 'garden',
    name: 'Garden',
    image: { id: 'i', path: 'garden.png', type: 'image' },
    spriteWidth: 16,
    spriteHeight: 16,
    columns: 2,
    rows: 3,
    pieces,
    sprites: sprites.map((one) => (one.id === 0 ? { ...one, moves } : one)),
  } as SpriteSetData
}

/** The file of the sheet, read once more for each of them. */
function pictureOf(extra?: { readonly x: number; readonly y: number; readonly colour: string }): ImageSource {
  const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 48 })
  const context = canvas.getContext('2d')
  const lay = (rows: readonly string[], left: number) =>
    rows.forEach((row, y) => {
      ;[...row].forEach((letter, x) => {
        if (!context || letter === '.') return
        context.fillStyle = COLOURS[letter]
        context.fillRect(left + x, y, 1, 1)
      })
    })
  lay(FLOWER, 0)
  lay(STONE, 16)
  if (context && extra) {
    context.fillStyle = extra.colour
    context.fillRect(extra.x, extra.y, 1, 1)
  }
  const image = { width: 32, height: 48, image: canvas, isLoaded: true, filtering: ImageFiltering.Pixel }
  return { ...image, ready: new Promise(() => {}) } as unknown as ImageSource
}

const spritesOf = (data: SpriteSetData, image: ImageSource, ready = new ReadySteps()) =>
  withMovement(data, createSprites(data, new Map([['i', createSpriteSheet(image, data)]])), ready)

/** What is drawn of `sprite` at each quarter of a second: where from, and how far to the right. */
function shownOf(sprite: Sprite) {
  const drawn: { from: unknown; left: number; top: number }[] = []
  const ctx = {
    opacity: 1,
    save() {},
    restore() {},
    translate() {},
    multiply() {},
    scale() {},
    drawImage: (from: unknown, left: number, top: number) => drawn.push({ from, left, top }),
  } as unknown as ExcaliburGraphicsContext
  for (let beat = 0; beat < 40; beat++) {
    pictureClockOf(ctx).ms = beat * 200
    sprite.draw(ctx, 0, 0)
  }
  return drawn
}

export default async () => {
  if (!DOM_AVAILABLE) return

  await describe('a picture that moves in a ready-made way', async () => {
    await it('takes its steps from a picture of their own, and the sheet stays as it is', async () => {
      const image = pictureOf()
      const head = spritesOf(sheetOf(WIND), image)[0]
      const shown = shownOf(head)
      const others = shown.filter(({ from }) => from !== image.image)
      expect(head instanceof MovingSprite && head.canMove).toBe(true)
      expect(others.length > 0 && others.length < shown.length).toBe(true)
      expect([...new Set(others.map(({ from }) => from))].length).toBe(1)
      expect((others[0].from as HTMLCanvasElement).getAttribute('filtering')).toBe(ImageFiltering.Pixel)
      // One beside the other, and none of them cut.
      expect(others.every(({ left, top }) => left % 16 === 0 && top % 48 === 0)).toBe(true)
    })

    await it('moves as a whole, and a tile of it in which nothing does stands still', async () => {
      const { 0: head, 4: foot } = spritesOf(sheetOf(WIND), pictureOf())
      const isMoving = (sprite: Sprite) => sprite instanceof MovingSprite && sprite.canMove
      expect([head, foot].map((sprite) => sprite instanceof MovingSprite)).toStrictEqual([true, true])
      expect([head, foot].map(isMoving)).toStrictEqual([true, false])
      expect(new Set(shownOf(foot).map(({ left, top }) => `${left},${top}`)).size).toBe(1)
    })

    await it('stands still where nothing in it can move that way, or the way is none we know', async () => {
      const alone = { ...sheetOf(undefined), sprites: [{ id: 1, col: 1, row: 0, moves: WIND }] } as SpriteSetData
      const stone = spritesOf(alone, pictureOf())[1]
      expect(stone instanceof MovingSprite && stone.canMove).toBe(false)
      for (const moves of [{ way: 'dances' }, { way: 'sways', speed: 'at once' }, { way: 7 }]) {
        expect(spritesOf(sheetOf(moves), pictureOf())[0] instanceof MovingSprite).toBe(false)
      }
    })

    await it('stands still where a sheet says its tiles are larger than any picture', async () => {
      for (const side of [1024, 1e9]) {
        const sheet = { ...sheetOf(WIND), spriteWidth: side, spriteHeight: side }
        const sprite = spritesOf(sheet, pictureOf())[0]
        expect([sprite instanceof MovingSprite, (sprite as MovingSprite).canMove]).toStrictEqual([true, false])
      }
    })

    await it('stands still where a tile is as long as a tower, or ends within a pixel', async () => {
      const sizes = [
        [16, 4096],
        [16.5, 16.5],
      ]
      for (const [spriteWidth, spriteHeight] of sizes) {
        const pieces = spriteHeight > 16.5 ? [] : undefined
        const sprite = spritesOf({ ...sheetOf(WIND, pieces), spriteWidth, spriteHeight }, pictureOf())[0]
        expect([sprite instanceof MovingSprite, (sprite as MovingSprite).canMove]).toStrictEqual([true, false])
      }
    })

    await it('goes as fast as somebody chose', async () => {
      const untilNext = (speed?: string) => {
        const sprite = spritesOf(sheetOf({ way: 'sways', ...(speed && { speed }) }), pictureOf())[0]
        return (sprite as MovingSprite).untilNextStep({ ms: 0, isStill: false })
      }
      const [slow, usual, fast] = ['slow', undefined, 'fast'].map(untilNext)
      expect([slow / usual, usual / fast]).toStrictEqual([2, 2])
    })

    await it('follows a stroke on it, and is not worked out again for one on another picture', async () => {
      const ready = new ReadySteps()
      /** Its steps as they are on the canvas, and whether that has to go to the graphics card again. */
      const stepsOf = (image: ImageSource) => {
        const steps = shownOf(spritesOf(sheetOf(WIND), image, ready)[0]).filter(({ from }) => from !== image.image)
        const canvas = steps[0].from as HTMLCanvasElement
        const isNew = canvas.getAttribute('forceUpload') === 'true'
        canvas.removeAttribute('forceUpload')
        const places = [...new Set(steps.map(({ left, top }) => `${left},${top}`))].sort()
        const { data } = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ?? { data: [] }
        const reds = Array.from(data).filter((value, i) => i % 4 === 0 && value === 0xd0 && data[i + 1] === 0x20)
        return { isNew, places, reds: reds.length }
      }
      const before = stepsOf(pictureOf())
      expect([before.isNew, before.reds]).toStrictEqual([true, 0])
      expect(stepsOf(pictureOf({ x: 24, y: 8, colour: '#ffffff' }))).toStrictEqual({ ...before, isNew: false })
      // Once in each step, and where they were.
      const after = stepsOf(pictureOf({ x: 8, y: 3, colour: '#d02020' }))
      expect(after).toStrictEqual({ ...before, reds: before.places.length })
    })

    await it('shares one canvas with every other picture of its sheet', async () => {
      const both = sheetOf(WIND, [
        { col: 0, row: 0, columns: 1, rows: 3 },
        { col: 1, row: 0, columns: 1, rows: 3 },
      ])
      const sheet = { ...both, sprites: both.sprites.map((one) => (one.id === 1 ? { ...one, moves: GLINT } : one)) }
      const image = pictureOf()
      const sprites = spritesOf(sheet as SpriteSetData, image)
      const [flower, stone] = [0, 1].map((id) => shownOf(sprites[id]).filter(({ from }) => from !== image.image))
      expect([flower.length > 0, stone.length > 0]).toStrictEqual([true, true])
      expect(new Set([...flower, ...stone].map(({ from }) => from)).size).toBe(1)
      const placesOf = (shown: typeof flower) => new Set(shown.map(({ left, top }) => `${left},${top}`))
      expect([...placesOf(flower)].filter((place) => placesOf(stone).has(place))).toStrictEqual([])
    })
  })

  await describe('a picture with steps somebody drew on it', async () => {
    const OWN = '#d02020'
    const moves = (...steps: object[]) => ({
      steps: [{ id: 'picture', duration: 200 }, ...steps],
      neighbours: 'together',
    })
    const dot = { id: 'dot', duration: 100, x: 0, y: 3, colours: { r: OWN }, rows: ['r'] }
    const redsOf = (sprite: Sprite, image: ImageSource) => {
      const canvas = shownOf(sprite).find(({ from }) => from !== image.image)?.from as HTMLCanvasElement
      const { data } = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height) ?? { data: [] }
      return Array.from(data).filter((value, i) => i % 4 === 0 && value === 0xd0 && data[i + 1] === 0x20).length
    }

    await it('shows them for as long as each says, and only where something is drawn', async () => {
      const image = pictureOf()
      const { 0: head, 4: foot } = spritesOf(sheetOf(moves(dot)), image)
      const untilNext = (ms: number) => (head as MovingSprite).untilNextStep({ ms, isStill: false })
      expect([untilNext(0), untilNext(200), untilNext(300)]).toStrictEqual([200, 100, 200])
      expect([head, foot].map((sprite) => sprite instanceof MovingSprite && sprite.canMove)).toStrictEqual([
        true,
        false,
      ])
      expect(redsOf(head, image)).toBe(1)
    })

    await it('follows a stroke on the picture in every step, except where that has a pixel of its own', async () => {
      const ready = new ReadySteps()
      const sheet = sheetOf(moves(dot, { ...dot, id: 'beside', x: -6 }))
      const before = pictureOf()
      expect(redsOf(spritesOf(sheet, before, ready)[0], before)).toBe(2)
      // Under the pixel of the first step, and plain to see in the second one.
      const after = pictureOf({ x: 8, y: 3, colour: OWN })
      expect(redsOf(spritesOf(sheet, after, ready)[0], after)).toBe(3)
    })

    await it('is drawn anew when somebody draws on a step', async () => {
      const [ready, image] = [new ReadySteps(), pictureOf()]
      expect(redsOf(spritesOf(sheetOf(moves(dot)), image, ready)[0], image)).toBe(1)
      const more = { ...dot, rows: ['rrr'] }
      expect(redsOf(spritesOf(sheetOf(moves(more)), image, ready)[0], image)).toBe(3)
    })

    await it('stands still with steps that are none, or in which nobody drew', async () => {
      const wrong = [
        { steps: [] },
        { steps: [{ id: 'picture', duration: 300 }, dot, dot] },
        moves({ ...dot, rows: 7 }),
        moves({ ...dot, id: '' }),
        moves({ ...dot, duration: 'long' }),
        moves({ id: 'none', duration: 100 }),
      ]
      for (const one of wrong) {
        const sprite = spritesOf(sheetOf(one), pictureOf())[0]
        expect(sprite instanceof MovingSprite && sprite.canMove).toBe(false)
      }
    })
  })
}
