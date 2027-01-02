import { describe, expect, it } from '@gjsify/unit'

import { isOutline } from './colour-kinds.ts'
import { lightnessOf, rgbaOf } from './colour.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { rampsOf } from './colour-ramps.ts'
import { mayMove, movedBy, waysToMove } from './moved-by.ts'
import {
  BREAD,
  CANDLE,
  CANDLESTICK,
  COIN,
  DOOR_MAT,
  FIREFLIES,
  FLOWER_TUB,
  GARLAND,
  GLASS_WALL,
  MOSS,
  POND,
  STREAM,
  SUNFLOWER,
  THRONE,
  WATERING_CAN,
} from './moving.fixture.ts'
import { type Movement, MOVING_WAYS, type MovingWay, NEIGHBOURS_OF } from './movement.ts'
import { dotsOf } from './pixel-map.ts'

const PICTURES = { SUNFLOWER, FLOWER_TUB, CANDLESTICK, STREAM, POND, COIN, FIREFLIES }
const STONE: Drawing = { rows: ['....', '.ss.', '.ss.', '....'], colours: { s: '#808080' } }

/** The first row of the tub itself. */
const RIM_OF_TUB = 9

/** Every ready-made way of every picture that can move so. */
const ALL = Object.entries(PICTURES).flatMap(([name, drawing]) =>
  MOVING_WAYS.flatMap((way) => {
    const movement = movedBy(drawing, way)
    return movement ? [{ what: `${name} ${way}`, drawing, way, ...movement }] : []
  }),
)

const outlineOf = (drawing: Drawing): number =>
  dotsOf(drawing).filter(({ letter }) => isOutline(drawing.colours[letter])).length

function moved(drawing: Drawing, way: MovingWay): Movement {
  const movement = movedBy(drawing, way)
  if (!movement) throw new Error(`it stands still, and ${way} was asked`)
  return movement
}

const inColours = ({ rows, colours }: Drawing): string[] =>
  rows.map((row) => [...row].map((letter) => (letter === CLEAR ? '-' : colours[letter])).join(' '))

/** Which rows of the picture are not as they were in some step. */
function rowsThatChange(drawing: Drawing, { pictures }: Movement): number[] {
  const still = inColours(drawing)
  return still.flatMap((row, y) => (pictures.some((picture) => inColours(picture)[y] !== row) ? [y] : []))
}

export default async () => {
  await describe('a picture that moves in a ready-made way', async () => {
    await it('has a way for each picture', async () => {
      const ways = (drawing: Drawing) => MOVING_WAYS.filter((way) => movedBy(drawing, way) !== null)
      expect(ways(SUNFLOWER)).toContain('sways')
      expect(ways(FLOWER_TUB)).toContain('sways')
      expect(ways(CANDLESTICK)).toContain('flickers')
      expect(ways(STREAM)).toContain('flows')
      expect(ways(POND)).toContain('flows')
      expect(ways(COIN)).toContain('glitters')
      expect(ways(FIREFLIES)).toContain('bobs')
    })

    await it('loses nothing of its edge in any step', async () => {
      const less = ALL.filter(({ drawing, pictures }) => pictures.some((one) => outlineOf(one) < outlineOf(drawing)))
      expect(less.map(({ what }) => what)).toStrictEqual([])
    })

    await it('stays as large as it is, with a colour for every letter', async () => {
      for (const { drawing, pictures } of ALL) {
        for (const picture of pictures) {
          expect(sizeOf(picture)).toStrictEqual(sizeOf(drawing))
          expect(dotsOf(picture).every(({ letter }) => letter in picture.colours)).toBe(true)
        }
      }
    })

    await it('shows each picture it brings, once, and none that looks as it does itself', async () => {
      for (const { drawing, pictures, steps } of ALL) {
        const looks = [drawing, ...pictures].map((one) => inColours(one).join('\n'))
        expect(new Set(looks).size).toBe(looks.length)
        expect([...new Set(steps.map(({ picture }) => picture))].sort()).toStrictEqual(looks.map((_, i) => i))
      }
    })

    await it('stays equally long at every step where the wind goes from cell to cell', async () => {
      const windy = ALL.filter(({ way }) => NEIGHBOURS_OF[way] === 'wind')
      expect(windy.length > 0).toBe(true)
      for (const { steps } of windy) expect(new Set(steps.map(({ beats }) => beats)).size).toBe(1)
    })

    await it('leaves a stone alone', async () => {
      expect(['sways', 'flows', 'flickers'].map((way) => movedBy(STONE, way as MovingWay))).toStrictEqual([
        null,
        null,
        null,
      ])
    })

    await it('leaves an empty picture alone', async () => {
      const empty: Drawing = { rows: ['....', '....'], colours: {} }
      expect(MOVING_WAYS.map((way) => movedBy(empty, way))).toStrictEqual(MOVING_WAYS.map(() => null))
    })
  })

  await describe('what is offered for a picture', async () => {
    const waysOf = (drawing: Drawing) => waysToMove(drawing).map(({ way }) => way)
    /** What says something about a picture. */
    const ownWayOf = (drawing: Drawing) => waysOf(drawing).filter((way) => way !== 'glitters' && way !== 'bobs')
    const rampOf = (name: string) => rampsOf(new Map()).find((ramp) => ramp.name === name)?.colours ?? []

    await it('is fire only where something burns', async () => {
      const burning = { BREAD, THRONE, COIN, MOSS, SUNFLOWER, CANDLE, CANDLESTICK }
      const offered = Object.entries(burning).filter(([, drawing]) => waysOf(drawing).includes('flickers'))
      expect(offered.map(([name]) => name)).toStrictEqual(['CANDLE', 'CANDLESTICK'])
    })

    await it('is water only where water is', async () => {
      const wet = { GLASS_WALL, GARLAND, WATERING_CAN, STREAM, POND }
      const offered = Object.entries(wet).filter(([, drawing]) => waysOf(drawing).includes('flows'))
      expect(offered.map(([name]) => name)).toStrictEqual(['STREAM', 'POND'])
    })

    await it('is wind only for what grows', async () => {
      const green = { DOOR_MAT, MOSS, GLASS_WALL, SUNFLOWER, FLOWER_TUB }
      const offered = Object.entries(green).filter(([, drawing]) => waysOf(drawing).includes('sways'))
      expect(offered.map(([name]) => name)).toStrictEqual(['SUNFLOWER', 'FLOWER_TUB'])
    })

    await it('takes a long stem for no edge that somebody made', async () => {
      const stem = Array.from({ length: 30 }, () => '....g....')
      const flower: Drawing = {
        rows: ['.........', '...yyy...', '..yyyyy..', '..yyyyy..', '...yyy...', ...stem],
        colours: { y: '#f6c430', g: '#3f9d3f' },
      }
      expect(ownWayOf(flower)).toStrictEqual(['sways'])
    })

    await it('knows water and fire in the colours the drawing page has for them', async () => {
      const pond = (base: string, light: string): Drawing => ({
        rows: ['.bbbbbb.', 'bbbbbbbb', 'bblllbbb', 'bbbbbbbb', '.bbbbbb.'],
        colours: { b: base, l: light },
      })
      for (const name of ['blue', 'turquoise']) {
        const [, dark, middle, light] = rampOf(name)
        expect([dark, middle].map((base) => ownWayOf(pond(base, light)))).toStrictEqual([['flows'], ['flows']])
      }
      const [, red, orange] = rampOf('orange')
      const fire: Drawing = {
        rows: ['...r....', '..rr.r..', '..rorr..', '.rooorr.', '.royyor.', 'rroyyorr', '.rroorr.'],
        colours: { r: red, o: orange, y: rampOf('yellow')[3] },
      }
      expect(ownWayOf(fire)).toStrictEqual(['flickers'])
    })

    await it('flows as lava only where somebody drew the ground', async () => {
      const ground = (base: string, light: string): Drawing => ({
        rows: ['bbbbbbbb', 'bblllbbb', 'bbbbbbbb', 'bbbbbllb', 'bbbbbbbb'],
        colours: { b: base, l: light },
      })
      const [lava, carpet, pond] = [
        ground('#d9592b', '#f6c445'),
        ground('#e0484f', '#f8c832'),
        ground('#4aa8e0', '#a5e6f5'),
      ]
      const isOffered = (isOwnGround: boolean) =>
        [lava, carpet, pond].map((one) => waysToMove(one, isOwnGround).some(({ way }) => way === 'flows'))
      // No colour tells a red carpet with gold on it from lava, so nobody but who drew it is asked to.
      expect([isOffered(false), isOffered(true)]).toStrictEqual([
        [false, false, true],
        [true, true, true],
      ])
      expect([mayMove(lava, 'flows'), mayMove(lava, 'glitters')]).toStrictEqual([false, true])
      // The same marks go the same way, and each step stays twice as long.
      const [slow, usual] = [moved(lava, 'flows'), moved(pond, 'flows')]
      expect(slow.pictures.map(({ rows }) => rows)).toStrictEqual(usual.pictures.map(({ rows }) => rows))
      expect(slow.steps).toStrictEqual(usual.steps.map(({ picture, beats }) => ({ picture, beats: beats * 2 })))
    })

    await it('flows as water where both are, and lava without any light gets a glint', async () => {
      const shore: Drawing = {
        rows: ['ssssssss', 'swwwwwws', 'swwllwws', 'swwwwwws', 'ssssssss'],
        colours: { s: '#e6a060', w: '#4aa8e0', l: '#a5e6f5' },
      }
      expect(rowsThatChange(shore, moved(shore, 'flows'))).toStrictEqual([2])
      // Whichever red, orange or gold somebody picks.
      const picked = [...rampOf('red').slice(1, 4), ...rampOf('orange').slice(1, 4), rampOf('yellow')[2], '#d99a1f']
      const all = picked.map((b) => ({ rows: ['bbbbbbbb', 'bbllbbbb', 'bbbbbbbb'], colours: { b, l: '#fff3b0' } }))
      expect(all.filter((one) => movedBy(one, 'flows') === null)).toStrictEqual([])
      const plain: Drawing = { rows: Array<string>(5).fill('rrrrrrrr'), colours: { r: '#d0601f' } }
      expect(rowsThatChange(plain, moved(plain, 'flows')).length).toBe(1)
    })

    await it('begins with what moves most of it, and ends with what everything can do', async () => {
      const beside = (left: Drawing, right: Drawing): Drawing => {
        const { width, height } = sizeOf(left)
        const line = (y: number) =>
          (right.rows[y] ?? '.'.repeat(sizeOf(right).width)).replace(/[a-z]/g, (one) => one.toUpperCase())
        return {
          rows: Array.from(
            { length: Math.max(height, right.rows.length) },
            (_, y) => `${left.rows[y] ?? '.'.repeat(width)}.${line(y)}`,
          ),
          colours: {
            ...left.colours,
            ...Object.fromEntries(
              Object.entries(right.colours).map(([letter, colour]) => [letter.toUpperCase(), colour]),
            ),
          },
        }
      }
      expect(waysOf(beside(SUNFLOWER, POND))).toStrictEqual(['sways', 'flows', 'glitters', 'bobs'])
      expect(waysOf(beside(STREAM, CANDLE))).toStrictEqual(['flows', 'flickers', 'glitters', 'bobs'])
      expect(waysOf(COIN)).toStrictEqual(['glitters', 'bobs'])
    })
  })

  await describe('what moves and what stays', async () => {
    await it('sways the flowers of a tub, and the tub stands', async () => {
      const rows = rowsThatChange(FLOWER_TUB, moved(FLOWER_TUB, 'sways'))
      expect(rows.length > 0).toBe(true)
      expect(Math.max(...rows) < RIM_OF_TUB).toBe(true)
    })

    await it('sways only what grows', async () => {
      for (const drawing of [CANDLESTICK, COIN, POND, FIREFLIES]) expect(movedBy(drawing, 'sways')).toBe(null)
    })

    await it('takes yellow petals for no flame', async () => {
      for (const drawing of [SUNFLOWER, FLOWER_TUB]) expect(movedBy(drawing, 'flickers')).toBe(null)
    })

    await it('keeps the foot of a sunflower on the ground', async () => {
      const rows = rowsThatChange(SUNFLOWER, moved(SUNFLOWER, 'sways'))
      expect(rows.length > 0).toBe(true)
      expect(Math.max(...rows) < SUNFLOWER.rows.length - 3).toBe(true)
    })

    await it('lets the flames of a candlestick lean, and its foot stands', async () => {
      const wax = CANDLESTICK.rows.findIndex((row) => dotsOf({ rows: [row] }).some(({ letter }) => isWax(letter)))
      const solid = ({ rows, colours }: Drawing) =>
        rows
          .slice(wax + 5)
          .map((row) => row.replace(/./g, (one) => (rgbaOf(colours[one] ?? '#00000000')[3] < 255 ? CLEAR : one)))
      for (const step of moved(CANDLESTICK, 'flickers').pictures) expect(solid(step)).toStrictEqual(solid(CANDLESTICK))

      function isWax(letter: string): boolean {
        return CANDLESTICK.colours[letter] === '#fff3d2'
      }
    })

    await it('brings each mark of a stream back to the top after as many steps as there are', async () => {
      const { pictures, steps } = moved(STREAM, 'flows')
      expect(steps.map(({ picture }) => picture)).toStrictEqual([0, ...pictures].map((_, i) => i))
      // As much light on the water in each step, but for what is under the bank.
      const marks = (drawing: Drawing) =>
        dotsOf(drawing).filter(({ letter }) => lightnessOf(drawing.colours[letter]) > 180).length
      for (const step of pictures) expect(Math.abs(marks(step) - marks(STREAM)) <= 4).toBe(true)
    })

    await it('keeps a firefly whole and in the picture', async () => {
      const dots = dotsOf(FIREFLIES).length
      const { pictures } = moved(FIREFLIES, 'bobs')
      expect(pictures.length > 1).toBe(true)
      expect(pictures.every((step) => dotsOf(step).length === dots)).toBe(true)
    })

    await it('is still for most of the time where something glitters', async () => {
      const { steps } = moved(COIN, 'glitters')
      const long = (still: boolean) =>
        steps.filter(({ picture }) => (picture === 0) === still).reduce((sum, { beats }) => sum + beats, 0)
      expect(long(true) > 3 * long(false)).toBe(true)
    })
  })
}
