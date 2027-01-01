/** When a map nobody touches looks different by itself: the editor draws it again then, and not before. */

import { describe, expect, it } from '@gjsify/unit'
import {
  Animation,
  AnimationStrategy,
  Entity,
  Graphic,
  GraphicsComponent,
  GraphicsGroup,
  type Scene,
  type Tile,
  vec,
} from 'excalibur'

import { BakedChunksComponent } from '../components/index.ts'
import { untilNextPicture } from './next-picture.ts'
import { makeChunkGrid } from './tile-chunks.ts'

/** A picture that never changes; a real one needs a DOM, and Node has none. */
class Plain extends Graphic {
  clone(): Plain {
    return new Plain()
  }
  protected _drawImage(): void {}
}

const picture = () => new Plain({ width: 1, height: 1 })

const moving = (duration: number, frames = 2) =>
  new Animation({
    frames: Array.from({ length: frames }, () => ({ graphic: picture(), duration })),
    strategy: AnimationStrategy.Loop,
  })

function thing(graphic: Graphic): Entity {
  const graphics = new GraphicsComponent()
  graphics.use(graphic)
  return new Entity([graphics])
}

function ground(...graphics: Graphic[]): Entity {
  return new Entity([water(...graphics)])
}

function water(...graphics: Graphic[]): BakedChunksComponent {
  const baked = new BakedChunksComponent(makeChunkGrid({ columns: 4, rows: 4 }))
  const live = [{ tile: { getGraphics: () => graphics } as unknown as Tile, from: 0 }]
  const slot = { canvas: null, live, width: 1, height: 1, placeholder: null }
  baked.slots[0][0] = slot
  baked.liveInSight.push(slot)
  return baked
}

const until = (...entities: Entity[]) => untilNextPicture({ world: { entities } } as unknown as Scene)

export default async () => {
  await describe('until the next picture', async () => {
    await it('is for ever where nothing is animated', async () => {
      expect(until()).toBe(Number.POSITIVE_INFINITY)
      expect(until(thing(picture()), ground(picture()))).toBe(Number.POSITIVE_INFINITY)
      expect(until(thing(moving(200, 1)))).toBe(Number.POSITIVE_INFINITY)
    })

    await it('is the time the first of the things and of the water has left', async () => {
      const flower = moving(200)
      expect(until(thing(moving(300)), thing(flower))).toBe(200)
      flower.tick(150)
      expect(until(thing(moving(300)), thing(flower))).toBe(50)
      expect(until(thing(moving(300)), ground(moving(120)))).toBe(120)
    })

    await it('finds an animation inside a group and heeds its speed', async () => {
      const fast = moving(200)
      fast.speed = 2
      const group = new GraphicsGroup({ members: [picture(), { graphic: fast, offset: vec(0, 0) }] })
      expect(until(thing(group))).toBe(100)
    })

    await it('leaves out what stands still or is out of sight', async () => {
      const paused = moving(200)
      paused.pause()
      const far = thing(moving(200))
      far.addTag('ex.offscreen')
      expect(until(thing(paused), far)).toBe(Number.POSITIVE_INFINITY)
      const hidden = thing(moving(200))
      hidden.get(GraphicsComponent).isVisible = false
      const left = water(moving(200))
      left.liveInSight.length = 0
      expect(until(hidden, new Entity([left]))).toBe(Number.POSITIVE_INFINITY)
    })
  })
}
