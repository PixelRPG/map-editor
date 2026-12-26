import { describe, expect, it } from '@gjsify/unit'
import { Actor, Graphic, vec } from 'excalibur'
import { bringSpeakersInFront } from './speaker-in-front.ts'

class Picture extends Graphic {
  protected _drawImage(): void {}

  clone(): Picture {
    return new Picture({ width: this.width, height: this.height })
  }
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
