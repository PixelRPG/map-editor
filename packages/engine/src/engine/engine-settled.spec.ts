import { describe, expect, it } from '@gjsify/unit'
import { PaintCellsCommand } from '../commands/index.ts'
import { DOM_AVAILABLE, open } from './played-project.ts'

const paint = (tileX: number) =>
  new PaintCellsCommand({
    layerId: 'ground',
    cells: [{ tileX, tileY: 0, sprites: [{ spriteSetId: 'terrain', spriteId: 1 }], previousSprites: [] }],
  })

export default async () => {
  await describe('an engine somebody else edits along with', async () => {
    if (!DOM_AVAILABLE) return

    await it('says when it stands on a map, and waits for every change asked for', async () => {
      const { engine } = await open()
      expect(engine.whenSettled()).toBeNull()
      const first = engine.loadMap('cave')
      const second = engine.loadMap('room')
      let settledOn: string | null = null
      const settled = engine.whenSettled()?.then(() => {
        settledOn = engine.currentMapId
      })
      expect(settled).toBeDefined()
      await Promise.all([first, second, settled])
      expect(settledOn).toBe('room')
      expect(engine.whenSettled()).toBeNull()
    })

    await it('settles after a change that failed, too', async () => {
      const { engine } = await open()
      const failed = engine.loadMap('nowhere').catch(() => 'failed')
      await engine.whenSettled()
      expect(await failed).toBe('failed')
      expect(engine.whenSettled()).toBeNull()
    })

    await it('lets go of a map it left, with what was painted on it', async () => {
      const { engine, maps } = await open()
      engine.executeCommand(paint(2))
      await engine.loadMap('cave')
      engine.releaseMap('room')
      const ground = maps.room.layers[0]
      expect(ground.sprites?.map(({ x }) => x)).toStrictEqual([2])
      // Somebody else paints there now; coming back shows it.
      ground.sprites = [...(ground.sprites ?? []), { x: 4, y: 0, spriteSetId: 'terrain', spriteId: 1 }]
      await engine.loadMap('room')
      engine.releaseMap('room')
      expect(maps.room.layers[0].sprites?.map(({ x }) => x)).toStrictEqual([2, 4])
    })

    await it('keeps what is painted on a map that somebody took a copy of while it was opened', async () => {
      const { engine, maps } = await open()
      let isOpen = false
      const opening = engine.loadMap('cave').then(() => {
        isOpen = true
      })
      while (!isOpen) {
        for (const mapId of ['room', 'cave']) engine.releaseMap(mapId)
        await Promise.resolve()
      }
      await opening
      engine.executeCommand(paint(2))
      engine.releaseMap('cave')
      expect(maps.cave.layers[0].sprites?.map(({ x }) => x)).toStrictEqual([2])
    })

    await it('loads a map once when it is asked for twice at the same time', async () => {
      const { engine } = await open()
      const resource = engine.gameProjectResource
      const [a, b] = await Promise.all([resource?.loadMap('cave'), resource?.loadMap('cave')])
      expect(a === b).toBe(true)
    })
  })
}
