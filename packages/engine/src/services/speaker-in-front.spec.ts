import { describe, expect, it } from '@gjsify/unit'
import { Actor, Graphic, ImageSource, Sprite, vec } from 'excalibur'
import { bringSpeakersInFront } from './speaker-in-front.ts'

class Picture extends Graphic {
  protected _drawImage(): void {}

  clone(): Picture {
    return new Picture({ width: this.width, height: this.height })
  }
}

const DOM_AVAILABLE = typeof document !== 'undefined'

/** A picture of 16 by 32 with somebody in it who is `tall`, their feet at the lower edge. */
function drawn(tall: number): Sprite {
  const canvas = document.createElement('canvas') as HTMLCanvasElement
  canvas.width = 16
  canvas.height = 32
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D
  pen.fillStyle = '#ff0000'
  pen.fillRect(0, 32 - tall, 16, tall)
  const image = new ImageSource('drawn.png')
  Object.defineProperties(image, { isLoaded: { value: true }, image: { value: canvas } })
  return new Sprite({ image, sourceView: { x: 0, y: 0, width: 16, height: 32 } })
}

/** Somebody one tile wide and two high whose feet are at `y`. */
function person(x: number, y: number, height = 32): Actor {
  const actor = new Actor({ pos: vec(x, y - height / 2), width: 16, height })
  actor.graphics.use(new Picture({ width: 16, height }))
  actor.z = 100 + y / 100
  return actor
}

export default async () => {
  await describe('whoever speaks', async () => {
    await it('is over a tall one before them until the text is away', async () => {
      const [granny, giant] = [person(0, 100), person(0, 116, 48)]
      const was = granny.z
      const back = bringSpeakersInFront([granny], [granny, giant])
      expect(granny.z > giant.z).toBe(true)
      back()
      expect(granny.z).toBe(was)
    })

    await it('stays in place where the face is seen: over a hero below them, beside others, before others', async () => {
      const granny = person(0, 100)
      const was = granny.z
      for (const other of [person(0, 116), person(14, 116, 48), person(0, 84, 48)]) {
        bringSpeakersInFront([granny], [other])
        expect(granny.z).toBe(was)
      }
    })

    const itWithCanvas = DOM_AVAILABLE ? it : it.skip
    await itWithCanvas('counts the hero, not the empty room in the picture above their head', async () => {
      // Granny is one tile high, and the hero stands on the tile below her.
      const [granny, small, big] = [person(0, 100, 16), person(0, 116), person(0, 116)]
      small.graphics.use(drawn(22))
      big.graphics.use(drawn(32))
      const was = granny.z
      bringSpeakersInFront([granny], [small])
      expect(granny.z).toBe(was)
      bringSpeakersInFront([granny], [big])
      expect(granny.z > big.z).toBe(true)
    })

    await it('hides nobody behind one who is not to be seen', async () => {
      const [granny, giant] = [person(0, 100), person(0, 116, 48)]
      const was = granny.z
      giant.graphics.isVisible = false
      bringSpeakersInFront([granny], [giant])
      expect(granny.z).toBe(was)
    })

    await it('keeps the place it has walked to meanwhile', async () => {
      const [granny, giant] = [person(0, 100), person(0, 116, 48)]
      const back = bringSpeakersInFront([granny], [giant])
      granny.z = 101.5
      back()
      expect(granny.z).toBe(101.5)
    })
  })
}
