import { describe, expect, it } from '@gjsify/unit'
import { type EventEmitter, type Engine as ExcaliburEngine, Vector } from 'excalibur'

import type { MapScene } from '../scenes/map.scene.ts'
import type { EngineEventMap } from '../types/index.ts'
import { EditorCamera } from './editor-camera.ts'

/** A map of 40 × 40 tiles, seen through a window of 10 × 10, looking at its middle. */
function rig(tileX: number, tileY: number) {
  const moves: { x: number; y: number }[] = []
  const camera = {
    zoom: 1,
    pos: new Vector(320, 320),
    move: async (to: Vector) => void moves.push({ x: to.x, y: to.y }),
  }
  const thing = { id: 'lost', layerId: 'l', tileX, tileY, defId: 'd' }
  const mapData = { tileWidth: 16, tileHeight: 16, columns: 40, rows: 40, objectPlacements: [thing] }
  const scene = { camera, mapResource: { mapData }, actors: [], world: { entityManager: { entities: [] } } }
  const editor = new EditorCamera(
    { screen: { resolution: { width: 160, height: 160 } } } as unknown as ExcaliburEngine,
    () => scene as unknown as MapScene,
    {} as EventEmitter<EngineEventMap>,
  )
  return { editor, moves, at: () => ({ x: camera.pos.x, y: camera.pos.y }) }
}

export default async () => {
  await describe('the camera that goes to a thing', async () => {
    await it('stays where it is when one sees it already', async () => {
      const { editor, moves, at } = rig(17, 22)
      expect(editor.goTo('lost', false)).toBe(true)
      expect([moves, at()]).toStrictEqual([[], { x: 320, y: 320 }])
    })

    await it('shows nothing beside the map for a thing in its corner', async () => {
      const { editor, moves } = rig(0, 39)
      editor.goTo('lost', false)
      expect(moves).toStrictEqual([{ x: 80, y: 560 }])
    })

    await it('is there at once where less motion is wanted', async () => {
      const { editor, moves, at } = rig(30, 20)
      editor.goTo('lost', true)
      expect([moves, at()]).toStrictEqual([[], { x: 488, y: 328 }])
    })

    await it('knows a thing that is not there', async () => {
      expect(rig(1, 1).editor.goTo('other', false)).toBe(false)
    })
  })
}
