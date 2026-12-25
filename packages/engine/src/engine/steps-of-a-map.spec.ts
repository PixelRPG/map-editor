/** Where the undo steps of a map are after everything that takes a person away from it. */

import { describe, expect, it } from '@gjsify/unit'
import { PaintCellsCommand, RemoveObjectCommand } from '../commands/index.ts'
import type { Engine } from '../engine.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent } from '../types/index.ts'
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

    await it('do not keep the map that was left, nor its things', async () => {
      const { engine } = await open()
      paint(engine, 1)
      const room = engine.excalibur.currentScene
      expect(room.entities.length).toBeGreaterThan(0)
      await engine.loadMap('cave')
      const cave = engine.excalibur.currentScene
      expect([room.entities.length, cave.entities.length > 0]).toStrictEqual([0, true])
      // The same map again shares its tiles with the scene before it.
      await engine.loadMap('cave')
      expect([cave.entities.length, engine.excalibur.currentScene.tileMaps.length > 0]).toStrictEqual([0, true])
      expect(engine.excalibur.currentScene.tileMaps.every(({ isActive }) => isActive)).toBe(true)
    })

    await it('bring a removed layer back with its paint, whose id no new layer got', async () => {
      const { engine } = await open()
      await engine.loadMap('room')
      engine.addLayer({ id: 'more', name: 'More', visible: true })
      const cells = [{ tileX: 2, tileY: 0, sprites: [{ spriteSetId: 'tiles', spriteId: 1 }], previousSprites: [] }]
      engine.executeCommand(new PaintCellsCommand({ layerId: 'more', cells }))
      engine.removeLayer('more')
      expect([...engine.usedLayerIds()]).toStrictEqual(['ground', 'more'])
      engine.undo()
      const map = engine.gameProjectResource?.getMapResource('room')
      const columns = () => {
        map?.syncShadowToMapData()
        return map?.mapData.layers.find(({ id }) => id === 'more')?.sprites?.map(({ x }) => x)
      }
      expect(columns()).toStrictEqual([2])
      engine.undo()
      expect(columns()).toStrictEqual([])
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

  await describe('a step that can do nothing any more', async () => {
    if (!DOM_AVAILABLE) return

    /** The row as tiles of `sheet`, over `previous`. */
    const row = (columns: number[], sheet: string, previous?: string) =>
      new PaintCellsCommand({
        layerId: 'ground',
        cells: columns.map((tileX) => ({
          tileX,
          tileY: 0,
          sprites: [{ spriteSetId: sheet, spriteId: 1 }],
          previousSprites: previous ? [{ spriteSetId: previous, spriteId: 1 }] : [],
        })),
      })
    /** A project that has lost the sheet "old" and the thing "counter". */
    const without = async () => {
      const { engine } = await open()
      const gone = { sheets: ['old'], things: ['counter'] }
      engine.setEditHistories(
        new EditHistories(undefined, {
          hasSheet: (id) => !gone.sheets.includes(id),
          hasEntity: (id) => !gone.things.includes(id),
        }),
      )
      await engine.loadMap('room')
      const sent: number[] = []
      engine.events.on(EngineEvent.COMMAND_REVERTED, ({ command }) => {
        sent.push((command.payload as { cells?: unknown[] }).cells?.length ?? 1)
      })
      return { engine, sent }
    }
    const sheets = (engine: Engine) => {
      const map = engine.gameProjectResource?.getMapResource('room')
      map?.syncShadowToMapData()
      return map?.mapData.layers[0].sprites?.map(({ x, spriteSetId }) => `${x} ${spriteSetId}`)
    }

    await it('says so and leaves the step before alone', async () => {
      const { engine } = await open()
      paint(engine, 1)
      engine.executeCommand(row([2], 'tiles'))
      engine.applyRemote({ command: row([2], 'friend', 'tiles'), direction: 'apply' })
      expect(engine.stepByHand('undo')?.changed).toBe(false)
      expect(painted(engine, 'room')).toStrictEqual([1, 2])
      expect(engine.stepByHand('undo')?.changed).toBe(true)
      expect(painted(engine, 'room')).toStrictEqual([2])
      expect(engine.stepByHand('undo')).toBe(null)
    })

    await it('brings back no tile of a sheet that was removed', async () => {
      const { engine, sent } = await without()
      engine.executeCommand(row([1], 'old'))
      engine.executeCommand(row([2], 'tiles'))
      const over = row([1], 'new', 'old')
      engine.executeCommand(over)
      expect(engine.stepByHand('undo')?.changed).toBe(false)
      expect(sheets(engine)).toStrictEqual(['1 new', '2 tiles'])
      expect(sent).toStrictEqual([])
    })

    await it('takes back the rest of a step when one of its tiles is of a removed sheet', async () => {
      const { engine, sent } = await without()
      const [lost, kept] = [row([1], 'tiles', 'old'), row([2], 'tiles')]
      engine.executeCommand(
        new PaintCellsCommand({ layerId: 'ground', cells: [...lost.payload.cells, ...kept.payload.cells] }),
      )
      expect(engine.stepByHand('undo')?.changed).toBe(true)
      expect(sheets(engine)).toStrictEqual(['1 tiles'])
      expect(sent).toStrictEqual([1])
      engine.stepByHand('redo')
      expect(sheets(engine)).toStrictEqual(['1 tiles', '2 tiles'])
    })

    await it('brings back no thing whose kind is gone from the library', async () => {
      const { engine, sent } = await without()
      const map = engine.gameProjectResource?.getMapResource('room')?.mapData
      const placement = map?.objectPlacements?.find(({ id }) => id === 'counter')
      if (!placement) throw new Error('no counter')
      engine.executeCommand(new RemoveObjectCommand({ placement }))
      expect(engine.stepByHand('undo')?.changed).toBe(false)
      expect(map?.objectPlacements?.some(({ id }) => id === 'counter')).toBe(false)
      expect(sent).toStrictEqual([])
    })
  })
}
