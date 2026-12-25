/** Where a map opens. Needs GLib. */

import { describe, expect, it } from '@gjsify/unit'
import type { Engine } from '@pixelrpg/gjs'

import { MapPlaces } from './map-places.ts'
import type { LoadedProject } from './project-loader.ts'

export default async () => {
  await describe('MapPlaces', async () => {
    await it('frames a map opened by Follow too: the friend may point at nothing yet', async () => {
      let framed = 0
      const engine = { currentMapId: 'cave', frameMap: () => ++framed } as unknown as Engine
      const places = new MapPlaces({
        engine: () => engine,
        projectPath: () => null,
        activeLayerId: () => null,
        following: () => true,
      })
      places.show({ resource: { data: {}, maps: new Map() } } as unknown as LoadedProject, 'cave')
      expect(framed).toBe(1)
    })
  })
}
