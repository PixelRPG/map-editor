/** Where the undo steps of a map are after everything that takes a person away from it. */

import { describe, expect, it } from '@gjsify/unit'
import { PaintCellsCommand } from '../commands/index.ts'
import type { Engine } from '../engine.ts'
import type { MapData } from '../types/data/index.ts'
import { EditHistories } from '../utils/edit-histories.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

const paint = (engine: Engine, tileX: number) =>
  engine.executeCommand(
    new PaintCellsCommand({
      layerId: 'ground',
      cells: [{ tileX, tileY: 0, sprites: [{ spriteSetId: 'tiles', spriteId: 1 }], previousSprites: [] }],
    }),
  )

/** Columns painted in the top row, on screen. */
function painted(engine: Engine, mapId: string): number[] {
  const map = engine.gameProjectResource?.getMapResource(mapId)
  map?.syncShadowToMapData()
  return map?.mapData.layers[0].sprites?.map(({ x }) => x) ?? []
}

export default async () => {
  await describe('the undo steps of a map', async () => {
    if (!DOM_AVAILABLE) return

    await it('are there again after another map, and each map has its own', async () => {
      const { engine } = await open()
      paint(engine, 1)
      paint(engine, 2)
      await engine.loadMap('cave')
      expect(engine.canUndo()).toBe(false)
      paint(engine, 3)
      await engine.loadMap('room')
      expect([engine.undo(), engine.undo(), engine.undo()]).toStrictEqual([true, true, false])
      expect([painted(engine, 'room'), painted(engine, 'cave')]).toStrictEqual([[], [3]])
      await engine.loadMap('cave')
      expect(engine.canUndo()).toBe(true)
      await engine.loadMap('room')
      engine.redo()
      expect(painted(engine, 'room')).toStrictEqual([1])
    })

    await it('are there again after a run through a door', async () => {
      const { engine } = await open()
      paint(engine, 1)
      engine.setRuntimeMode(true)
      await engine.loadMap('cave', { keepRuntimeMode: true })
      engine.setRuntimeMode(false)
      await engine.loadMap('room')
      expect(engine.undo()).toBe(true)
      expect(painted(engine, 'room')).toStrictEqual([])
    })

    await it('are there again in the next engine of the same project', async () => {
      const histories = new EditHistories()
      const kept: Record<string, MapData> = {}
      const start = async () => {
        const game = await open((maps) => Object.assign(maps, { ...maps, ...kept }))
        Object.assign(kept, game.maps)
        game.engine.setEditHistories(histories)
        await game.engine.loadMap('room')
        return game.engine
      }
      const first = await start()
      paint(first, 1)
      first.gameProjectResource?.getMapResource('room')?.syncShadowToMapData()
      const second = await start()
      const seen: boolean[] = []
      second.onUndoStackChanged(({ canUndo }) => void seen.push(canUndo))
      expect(seen).toStrictEqual([true])
      expect(painted(second, 'room')).toStrictEqual([1])
      second.undo()
      expect(painted(second, 'room')).toStrictEqual([])
    })
  })
}
