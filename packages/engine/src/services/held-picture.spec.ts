/** A thing made small for a hand, and where it is held. */

import { describe, expect, it } from '@gjsify/unit'
import { drawnSprite } from './drawn-sprite.fixture.ts'
import { type Grip, gripOf, heldLayer, heldPicture, type HeldPicture } from './held-picture.ts'
import { farEndOf } from './picture-axis.ts'
import { type Pixels, shrunk } from './small-picture.ts'

const COLOURS: Readonly<Record<string, number>> = { '#': 0xff000000, o: 0xff0000ff }

function pixels(rows: readonly string[]): Pixels {
  return {
    width: rows[0].length,
    height: rows.length,
    words: Uint32Array.from(rows.join(''), (dot) => COLOURS[dot] ?? 0),
  }
}

function rowsOf({ words, width }: Pixels): string[] {
  const dots = Array.from(words, (word) => Object.keys(COLOURS).find((dot) => COLOURS[dot] === word) ?? '.').join('')
  return dots.match(new RegExp(`.{${width}}`, 'g')) ?? []
}

/** It points up to the left. */
const SPOON = ['##....', '###...', '.##...', '...#..', '....#.', '.....#']
/** Its spout is on the left. */
const CAN = ['........', '...##...', '#..####.', '.######.', '...####.', '...####.']
const UP_LEFT = -Math.PI * 0.75

const HAND = { hand: { x: -5, y: 1.5 }, feet: { x: 0, y: 8 } }
const heldWith = (grip: Grip): HeldPicture => ({ picture: {} as HeldPicture['picture'], grip })

export default async () => {
  await describe('a thing made small', async () => {
    await it('has in each pixel the colour that fills most of it, and no mixture', async () => {
      const large = pixels(['##oo', '#ooo', '....', '...o'])
      expect(rowsOf(shrunk(large, { x: 0, y: 0, width: 4, height: 4 }, 2, 2))).toStrictEqual(['#o', '..'])
    })

    await it('is taken from its own place in a sheet', async () => {
      const sheet = pixels(['oo##', 'oo##', 'oo..', 'oo..'])
      expect(rowsOf(shrunk(sheet, { x: 2, y: 0, width: 2, height: 4 }, 1, 2))).toStrictEqual(['#', '.'])
    })

    await it('stays as it is where it is small enough', async () => {
      expect(rowsOf(shrunk(pixels(SPOON), { x: 0, y: 0, width: 6, height: 6 }, 6, 6))).toStrictEqual(SPOON)
    })

    await it('is no higher than most of who holds it', async () => {
      if (typeof document === 'undefined') return
      const rows = Array.from({ length: 16 }, (_, y) => '.'.repeat(y) + '#'.repeat(1) + '.'.repeat(15 - y))
      const sizeFor = (height: number) => heldPicture(drawnSprite(rows), height)?.picture.width
      expect([sizeFor(16), sizeFor(32)]).toStrictEqual([12, 16])
    })

    await it('is nothing for a picture with nothing on it', async () => {
      if (typeof document === 'undefined') return
      expect(heldPicture(drawnSprite(['....', '....']), 16)).toBe(null)
    })
  })

  await describe('the grip of a thing', async () => {
    await it('is near the lower end of a long one, which points away from there', async () => {
      const grip = gripOf(pixels(SPOON), UP_LEFT)
      expect([Math.round((grip?.x ?? 0) * 10), Math.round((grip?.y ?? 0) * 10), grip?.points]).toStrictEqual([
        18, 18, -1,
      ])
    })

    await it('is the top of any other, on the side it does not point to', async () => {
      expect(gripOf(pixels(CAN), null)).toStrictEqual({ x: 2.5, y: -1.5, points: -1, bottom: 3 })
      const mirrored = CAN.map((row) => [...row].reverse().join(''))
      expect(gripOf(pixels(mirrored), null)).toStrictEqual({ x: -2.5, y: -1.5, points: 1, bottom: 3 })
    })

    await it('is the left edge of a ball, which points nowhere', async () => {
      expect(gripOf(pixels(['.##.', '####', '####', '.##.']), null)).toStrictEqual({
        x: -1.5,
        y: -1.5,
        points: 1,
        bottom: 2,
      })
    })

    await it('is nowhere on an empty picture', async () => {
      expect(gripOf(pixels(['..', '..']), null)).toBe(null)
    })
  })

  await describe('a thing in a hand', async () => {
    await it('is behind the figure and points away from it, the same way on both sides', async () => {
      const held = heldWith({ x: 2.5, y: -1.5, points: -1, bottom: 3 })
      const seen = (facing: 'left' | 'right' | 'up' | 'down') => {
        const { x, isMirrored, isBehind } = heldLayer(held, facing, HAND)
        return [x, isMirrored, isBehind]
      }
      expect([seen('left'), seen('down'), seen('right'), seen('up')]).toStrictEqual([
        [-2, false, true],
        [-2, false, true],
        [2, true, true],
        [2, true, true],
      ])
    })

    await it('stands on the ground and not in it', async () => {
      const lowEdge = (bottom: number, feet = 8) => {
        const { y } = heldLayer(heldWith({ x: 0, y: -1.5, points: 1, bottom }), 'left', {
          ...HAND,
          feet: { x: 0, y: feet },
        })
        return HAND.hand.y + y + bottom
      }
      expect([lowEdge(3), lowEdge(9)]).toStrictEqual([6, 8])
    })

    await it('of a real picture is held by the end that is not far', async () => {
      if (typeof document === 'undefined') return
      const spoon = drawnSprite(SPOON)
      expect([farEndOf(spoon) === null, heldPicture(spoon, 16)?.grip.points]).toStrictEqual([false, -1])
    })
  })
}
