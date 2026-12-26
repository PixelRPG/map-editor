import { describe, expect, it } from '@gjsify/unit'
import { type Actor, EventEmitter } from 'excalibur'
import { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import type { EngineEventMap } from '../types/index.ts'
import { EditorModeComponent, RuntimeModeComponent } from '../components/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { MapEdgeSystem } from './map-edge.system.ts'

async function emptyMap() {
  const data = {
    id: 'm',
    name: 'M',
    version: '1.0.0',
    columns: 20,
    rows: 14,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, sprites: [] }],
  } as MapData
  const map = new MapResource('maps/m.json', { mapData: data, headless: true })
  await map.load()
  const scene = new MapScene(map, new EventEmitter<EngineEventMap>())
  const edge = new MapEdgeSystem(map)
  edge.onInitialize(scene.world, scene)
  const line = () => {
    edge.onUpdate(16)
    scene.world.entityManager.processEntityRemovals()
    const found = scene.world.entities.filter((entity) => entity.name === 'map-edge' && entity.isActive)
    return found.map((entity) => {
      const { pos, graphics } = entity as Actor
      return [pos.x, pos.y, graphics.current?.width, graphics.current?.height]
    })
  }
  return { data, scene, line }
}

export default async () => {
  await describe('the edge of a map', async () => {
    await it('is there on an empty map, around all of it, and goes with a new size', async () => {
      const { data, line } = await emptyMap()
      expect(line()).toStrictEqual([[-2, -2, 324, 228]])
      expect(line()).toHaveLength(1)
      Object.assign(data, { columns: 22, origin: { x: -2, y: 0 } })
      expect(line()).toStrictEqual([[-34, -2, 356, 228]])
    })

    await it('keeps its thickness on the screen', async () => {
      const { scene, line } = await emptyMap()
      scene.camera.zoom = 0.5
      expect(line()).toStrictEqual([[-4, -4, 328, 232]])
    })

    await it('is not part of the game', async () => {
      const { scene, line } = await emptyMap()
      expect(line()).toHaveLength(1)
      SessionState.unset(scene, EditorModeComponent)
      SessionState.set(scene, new RuntimeModeComponent())
      expect(line()).toStrictEqual([])
    })
  })
}
