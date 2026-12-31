/** What was left behind looks like the item it is. */

import { describe, expect, it } from '@gjsify/unit'
import { Actor, Color, type Graphic, Rectangle, Scene } from 'excalibur'
import { DroppedThingComponent, SpriteRefComponent } from '../components/index.ts'
import { DroppedLookSystem } from './dropped-look.system.ts'

export default async () => {
  await describe('something that was left behind', async () => {
    if (typeof document === 'undefined') {
      await it.skip('needs a canvas', async () => {})
      return
    }
    const COIN: Graphic = new Rectangle({ width: 8, height: 8, color: Color.Yellow })
    const left = (itemId: string, picture?: SpriteRefComponent) => {
      const scene = new Scene()
      const system = new DroppedLookSystem((id) => (id === 'coin' ? COIN : undefined))
      system.onInitialize(scene.world, scene)
      const body = new Actor()
      body.addComponent(new DroppedThingComponent({ id: 'drop', itemId, tileX: 1, tileY: 1, layerId: 'ground' }))
      if (picture) body.addComponent(picture)
      scene.add(body)
      return body.graphics.current
    }

    await it('has the picture of its item', async () => {
      expect(left('coin') === COIN).toBe(true)
    })

    await it('keeps one of its own, and has none where the item has none', async () => {
      expect(left('coin', new SpriteRefComponent('things', 3)) === undefined).toBe(true)
      expect(left('berry') === undefined).toBe(true)
    })
  })
}
