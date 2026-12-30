/** The two hands at what is carried, and where it rests. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, type ExcaliburGraphicsContext, type Graphic } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { drawnSprite, spriteOf } from './drawn-sprite.fixture.ts'
import { restsOnHead, setFigureLayer } from './figure-layers.ts'
import { raisedHands } from './raised-hands.ts'

const DOM_AVAILABLE = typeof document !== 'undefined'
const [SIZE, SKIN, EDGE] = [16, '#e0b090', '#301810']

/** Somebody in a dark outline, with skin inside of it unless `inside` says otherwise. */
function person(inside = SKIN, draw: (pen: CanvasRenderingContext2D) => void = () => {}): Actor {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = canvas.height = SIZE
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  pen.fillStyle = EDGE
  pen.fillRect(3, 2, 10, 13)
  pen.fillStyle = inside
  pen.fillRect(4, 3, 8, 11)
  draw(pen)
  const actor = new Actor({ width: SIZE, height: SIZE })
  const stands = spriteOf(canvas, SIZE, SIZE)
  actor.addComponent(new PlayerActorComponent({}, 'down', 0, 'idle-down'))
  actor.graphics.use(stands)
  return actor
}

/** Each box that is drawn: its left edge from the middle, and its colour. */
function boxesOf(hands: Graphic | null): [number, string][] {
  const boxes: [number, string][] = []
  const context = {
    drawRectangle: (at: { x: number }, _width: number, _height: number, colour: { toHex(): string }) =>
      void boxes.push([at.x, colour.toHex().slice(0, 7).toLowerCase()]),
  }
  const middle = (hands?.width ?? 0) / 2
  const drawn = hands as unknown as { _drawImage(ctx: ExcaliburGraphicsContext, x: number, y: number): void } | null
  drawn?._drawImage(context as unknown as ExcaliburGraphicsContext, -middle, 0)
  return boxes
}

const box = (size: number) => drawnSprite(Array.from({ length: size }, () => '#'.repeat(size)))

export default async () => {
  await describe('the hands at what is carried', async () => {
    if (!DOM_AVAILABLE) return

    await it('are of the skin of the figure and its outline, one at each side', async () => {
      const boxes = boxesOf(raisedHands(person(), 'down', box(10)))
      expect(boxes.map(([, colour]) => colour)).toStrictEqual([EDGE, SKIN, EDGE, SKIN])
      const lefts = boxes.filter(([, colour]) => colour === SKIN).map(([x]) => x)
      expect(lefts[0] < 0 && lefts[1] > 0).toBe(true)
    })

    await it('are of the colour around the eyes, whatever somebody wears or holds', async () => {
      const inYellow = person('#ffd040', (pen) => {
        pen.fillStyle = SKIN
        pen.fillRect(4, 5, 8, 4)
        pen.fillStyle = EDGE
        pen.fillRect(6, 6, 1, 2)
        pen.fillRect(9, 6, 1, 2)
        pen.fillStyle = '#b04030'
        pen.fillRect(8, 8, 1, 1)
      })
      expect(boxesOf(raisedHands(inYellow, 'down', box(10))).map(([, colour]) => colour)).toStrictEqual([
        EDGE,
        SKIN,
        EDGE,
        SKIN,
      ])
    })

    await it('are one alone from the side, in front', async () => {
      const at = (facing: 'left' | 'right') => boxesOf(raisedHands(person(), facing, box(10)))
      expect([at('left').length, at('right').length]).toStrictEqual([2, 2])
      expect([at('left')[0][0] < 0, at('right')[0][0] > 0]).toStrictEqual([true, true])
    })

    await it('are where the thing is held, and not where it is widest', async () => {
      const mushroom = drawnSprite([...Array(6).fill('############'), ...Array(5).fill('....####....')])
      const skins = boxesOf(raisedHands(person(), 'down', mushroom)).filter(([, colour]) => colour === SKIN)
      expect(skins.map(([x]) => x)).toStrictEqual([-2, 2])
    })

    await it('are none for a figure that is dark all over: nobody could tell them from it', async () => {
      expect(raisedHands(person('#38201a'), 'down', box(10))).toBe(null)
    })
  })

  await describe('what is carried', async () => {
    if (!DOM_AVAILABLE) return

    await it('rests one px in the hair, by what is drawn of it and not by its empty edge', async () => {
      const inEmptyRoom = drawnSprite(['........', '........', '..####..', '..####..', '........', '........'])
      expect(restsOnHead(person(), box(10))).toBe(1 - 5)
      expect(Math.round(restsOnHead(person(), inEmptyRoom))).toBe(1 - 1)
    })

    await it('rests on the hat of who wears one', async () => {
      const actor = person()
      // Four px high, with its lower edge on the hair.
      setFigureLayer(actor, 'head', { picture: box(4), at: 'head', x: 0, y: -2 })
      expect(restsOnHead(actor, box(10))).toBe(1 - 5 - 4)
    })
  })
}
