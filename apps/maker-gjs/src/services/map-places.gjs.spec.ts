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
        isFading: () => false,
      })
      places.show({ resource: { data: {}, maps: new Map() } } as unknown as LoadedProject, 'cave')
      expect(framed).toBe(1)
    })

    await it('opens a map once at the spot one looked at in World', async () => {
      const seen: unknown[] = []
      const engine = {
        currentMapId: 'cave',
        frameMap: () => seen.push('all of it'),
        openAtSpot: (spot: unknown, covers: () => boolean) => seen.push(spot, covers()) > 0,
      } as unknown as Engine
      const places = new MapPlaces({
        engine: () => engine,
        projectPath: () => null,
        activeLayerId: () => null,
        following: () => false,
        isFading: () => true,
      })
      const project = { resource: { data: {}, maps: new Map() } } as unknown as LoadedProject
      const spot = { x: 40, y: 56, zoom: 2, at: { x: 300, y: 200 } }
      places.ask('meadow', spot)
      places.show(project, 'cave')
      places.ask('cave', spot)
      places.show(project, 'cave')
      places.show(project, 'cave')
      expect(seen).toStrictEqual(['all of it', spot, true, 'all of it'])
    })
  })
}
