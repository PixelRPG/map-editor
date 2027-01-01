import { describe, expect, it } from '@gjsify/unit'

import { MapScene } from '../scenes/map.scene.ts'
import type { MapData, MapFloor } from '../types/data/MapData.ts'
import { liftNow } from './lift.ts'
import { SetMapFloorCommand } from './map-floor.command.ts'

const GRASS: MapFloor = { layerId: 'ground', spriteSetId: 'garden', spriteId: 1 }
const SAND: MapFloor = { layerId: 'ground', spriteSetId: 'beach', spriteId: 7 }

/** Duck-typed `MapScene` (no engine wiring) with a map that names `floor`. */
function sceneWith(floor?: MapFloor): { scene: MapScene; map: Pick<MapData, 'floor'> } {
  const scene = Object.create(MapScene.prototype) as MapScene
  const map: Pick<MapData, 'floor'> = floor ? { floor } : {}
  Object.assign(scene, { mapResource: { mapData: map } })
  return { scene, map }
}

export default async () => {
  await describe('SetMapFloorCommand', async () => {
    await it('names another floor, and gives the old one or none back', async () => {
      for (const before of [GRASS, null]) {
        const { scene, map } = sceneWith(before ?? undefined)
        const command = new SetMapFloorCommand({ before, after: SAND })
        command.apply(scene)
        expect(map.floor).toStrictEqual(SAND)
        command.revert(scene)
        expect(map).toStrictEqual(before ? { floor: GRASS } : {})
        command.reapply(scene)
        expect(map.floor).toStrictEqual(SAND)
      }
    })

    await it('leaves a floor alone that a friend named since', async () => {
      const { scene, map } = sceneWith(GRASS)
      const command = new SetMapFloorCommand({ before: GRASS, after: SAND })
      command.apply(scene)
      const snow = { ...SAND, spriteId: 9 }
      new SetMapFloorCommand({ before: SAND, after: snow }).apply(scene)
      command.revert(scene)
      expect(map.floor).toStrictEqual(snow)
    })

    await it('is lifted off for an edit that came before it, and what was there is back', async () => {
      const { scene, map } = sceneWith(SAND)
      const lift = liftNow(scene, new SetMapFloorCommand({ before: GRASS, after: SAND }))
      new SetMapFloorCommand({ before: SAND, after: GRASS }).apply(scene)
      lift?.apply(scene)
      expect(map.floor).toStrictEqual(SAND)
    })

    await it('passes over a floor no map may have', async () => {
      const { scene, map } = sceneWith(GRASS)
      new SetMapFloorCommand({ before: GRASS, after: { ...SAND, spriteId: -1 } }).apply(scene)
      expect(map.floor).toStrictEqual(GRASS)
    })
  })
}
