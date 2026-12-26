import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Circle, Scene, type TileMap, vec } from 'excalibur'

import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { createObjectPreviewActor, drawThingGhost } from './object-preview.ts'

const thing = (behaviour: string): EntityDefinition => ({
  id: behaviour,
  name: behaviour,
  components: [{ type: 'hostile', behaviour, aggroTiles: 3 }],
})

export default async () => {
  // Graphics need a DOM canvas, which only GJS / the browser provide.
  if (typeof document === 'undefined') return

  await describe('the ghost of an enemy in hand', async () => {
    const hover = { tileMap: { pos: vec(0, 0), tileWidth: 16, tileHeight: 16 } as TileMap, coords: { x: 2, y: 4 } }

    await it('has the ring of how far it would see around its tile, and none for one that does not come', async () => {
      const scene = Object.assign(new Scene(), { componentRegistry: BUILT_IN_COMPONENT_SPECS, mapResource: {} })
      const ghost = createObjectPreviewActor()
      const sight = ghost.children[0] as Actor
      drawThingGhost(ghost, scene, hover, thing('chase'))
      expect((sight.graphics.current as Circle).radius).toBe(48)
      expect([sight.graphics.isVisible, sight.globalPos.x, sight.globalPos.y]).toStrictEqual([true, 40, 72])
      drawThingGhost(ghost, scene, null, thing('chase'))
      expect(sight.graphics.isVisible).toBe(false)
      drawThingGhost(ghost, scene, hover, thing('patrol'))
      expect(sight.graphics.current).toBeFalsy()
    })
  })
}
