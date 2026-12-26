/**
 * From an edit on the canvas to the map file, with nobody pressing save.
 *
 * Driven through the real `EngineController`, the real commands and a real
 * `MapResource` on the project's own map data; only the engine widget, the
 * scene's screen half and the disk are stand-ins.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  AddLayerCommand,
  type Command,
  EngineEvent,
  executeCommandOnScene,
  type MapData,
  MapFormat,
  MapResource,
  MapScene,
  PaintCellsCommand,
  PlaceObjectCommand,
} from '@pixelrpg/engine'
import type { Engine as GjsEngine } from '@pixelrpg/gjs'

import { EngineController } from './engine-controller.ts'
import { MapPersistenceController } from './map-persistence-controller.ts'

const DELAY_MS = 20
const later = (ms = DELAY_MS * 3) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function makeMapData(id: string): MapData {
  return {
    id,
    name: id,
    version: '1.0.0',
    columns: 4,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [],
    objectPlacements: [],
    layers: [{ id: 'ground', name: 'Ground', visible: true, plane: 'ground', sprites: [] }],
  } as MapData
}

type Listener = (payload: unknown) => void

/** The engine widget as far as a map edit is concerned: maps, a scene and events. */
function makeEngine() {
  const listeners = new Map<string, Listener[]>()
  const events = {
    on: (name: string, listener: Listener) => {
      listeners.set(name, [...(listeners.get(name) ?? []), listener])
      return { close: () => {} }
    },
    emit: (name: string, payload: unknown) => {
      for (const listener of listeners.get(name) ?? []) listener(payload)
    },
  }
  const maps = new Map<string, MapResource>()
  const scenes = new Map<string, MapScene>()
  let mapData: ((id: string) => MapData | undefined) | undefined
  const engine = {
    excalibur: { gameProjectResource: { getMapResource: (id: string) => maps.get(id) } },
    unusable: false,
    currentMapId: null as string | null,
    initialize: async () => {},
    loadProject: async (_path: string, options: { mapData: typeof mapData }) => {
      mapData = options.mapData
    },
    loadMap: async (id: string) => {
      const resource = maps.get(id) ?? new MapResource(`maps/${id}.json`, { headless: true, mapData: mapData?.(id) })
      await resource.load()
      maps.set(id, resource)
      const entities: unknown[] = []
      const scene = Object.create(MapScene.prototype) as MapScene
      Object.assign(scene, {
        mapResource: resource,
        world: { entityManager: { entities } },
        add: (entity: unknown) => void entities.push(entity),
        spawnPlacement: () => {},
        despawnPlacement: () => {},
      })
      resource.addToScene(scene)
      scenes.set(id, scene)
      engine.currentMapId = id
    },
    dispose: () => {},
    onCameraZoomChanged: () => true,
    onUndoStackChanged: () => true,
    onSelectionChanged: () => true,
    onActiveZoneChanged: () => true,
    onPointerTileChanged: () => true,
    events,
  }
  const scene = () => scenes.get(engine.currentMapId ?? '') as MapScene
  return {
    widget: engine as unknown as GjsEngine,
    execute: (command: Command) =>
      executeCommandOnScene(scene(), events as unknown as Parameters<typeof executeCommandOnScene>[1], command),
    undo: (command: Command) => {
      command.revert(scene())
      events.emit(EngineEvent.COMMAND_REVERTED, { command })
    },
    applyFromPeer: (command: Command) => {
      command.apply(scene())
      events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { command, direction: 'apply' })
    },
  }
}

/** A window's worth of wiring around an open project with the maps `a` and `b`. */
async function openProject() {
  const project = new Map(['a', 'b'].map((id) => [id, makeMapData(id)]))
  const writes: Array<{ path: string; map: MapData }> = []
  const errors: string[] = []
  const disk = { fails: false }
  const canvas = { stroking: false }
  const folder = { maps: '/game/maps' }
  const engine = makeEngine()
  const controller = new EngineController(
    () => {},
    () => engine.widget,
    () => undefined,
    (id) => project.get(id),
    () => undefined,
  )
  const saver = new MapPersistenceController(
    {
      getMapResource: (id) => {
        const mapData = project.get(id)
        return mapData ? ({ mapData, sourcePath: `${folder.maps}/${id}.json` } as MapResource) : null
      },
      projectPath: () => '/game/game-project.json',
      collectPaintedTiles: (id) =>
        void controller.engine?.excalibur?.gameProjectResource?.getMapResource(id)?.syncShadowToMapData(),
      isStroking: () => canvas.stroking,
      showSaveFailed: (part) => void errors.push(part),
      sendMapEditorDataChange: () => {},
    },
    {
      pathInFolder: (folder: string, path: string) => folder + path,
      writeText: (path, contents) => {
        if (disk.fails) return false
        writes.push({ path, map: MapFormat.deserialize(contents) })
        return true
      },
    },
    DELAY_MS,
  )
  controller.on('map-edited', ({ mapId }) => saver.markEdited(mapId))
  await controller.ensureForMap('/game/game-project.json', 'a')
  return { project, writes, errors, disk, folder, canvas, engine, controller, saver }
}

const paint = (tileX: number, spriteId = 3) =>
  new PaintCellsCommand({
    layerId: 'ground',
    cells: [{ tileX, tileY: 0, sprites: [{ spriteSetId: 'tiles', spriteId }], previousSprites: [] }],
  })
const place = (id: string) =>
  new PlaceObjectCommand({ placement: { id, defId: 'sign', layerId: 'ground', tileX: 1, tileY: 1 } })
const tilesOf = (map: MapData | undefined) => map?.layers[0].sprites?.map((s) => s.x)

export default async () => {
  await describe('map edits save themselves', async () => {
    await it('writes a painted tile, a placed thing and a new layer', async () => {
      const { engine, writes } = await openProject()
      engine.execute(paint(2))
      engine.execute(place('sign-1'))
      engine.execute(new AddLayerCommand({ layer: { id: 'roof', name: 'Roof', visible: true } }))
      await later()
      expect(writes).toHaveLength(1)
      expect(writes[0].path).toBe('/game/maps/a.json')
      expect(tilesOf(writes[0].map)).toStrictEqual([2])
      expect(writes[0].map.objectPlacements?.map((p) => p.id)).toStrictEqual(['sign-1'])
      expect(writes[0].map.layers.map((l) => l.id)).toStrictEqual(['ground', 'roof'])
    })

    await it('writes no map outside the project, and says that it is not saved', async () => {
      const { engine, writes, errors, folder } = await openProject()
      folder.maps = '/elsewhere'
      engine.execute(paint(2))
      await later()
      expect(writes).toHaveLength(0)
      expect(errors).toStrictEqual(['edits'])
    })

    await it('writes what undo left', async () => {
      const { engine, writes } = await openProject()
      const stroke = paint(2)
      engine.execute(stroke)
      await later()
      engine.undo(stroke)
      await later()
      expect(writes.map((w) => tilesOf(w.map))).toStrictEqual([[2], []])
    })

    await it('writes an edit a peer made', async () => {
      const { engine, writes } = await openProject()
      engine.applyFromPeer(paint(1))
      await later()
      expect(tilesOf(writes[0]?.map)).toStrictEqual([1])
    })

    await it('lets the project see a placed thing at once, before anything is written', async () => {
      const { engine, project, writes } = await openProject()
      engine.execute(place('sign-1'))
      expect(project.get('a')?.objectPlacements?.map((p) => p.id)).toStrictEqual(['sign-1'])
      expect(writes).toHaveLength(0)
    })

    await it('writes nothing for opening, looking at and leaving a map', async () => {
      const { controller, saver, writes } = await openProject()
      await controller.ensureForMap('/game/game-project.json', 'b')
      saver.flush()
      await later()
      expect(writes).toHaveLength(0)
    })

    await it('turns a burst of edits into one write', async () => {
      const { engine, writes } = await openProject()
      for (const x of [0, 1, 2, 3]) engine.execute(paint(x))
      await later()
      expect(writes).toHaveLength(1)
      expect(tilesOf(writes[0].map)).toStrictEqual([0, 1, 2, 3])
    })

    await it('does not put off the write while somebody keeps editing', async () => {
      const { engine, writes } = await openProject()
      const end = Date.now() + DELAY_MS * 5
      while (Date.now() < end) {
        engine.execute(paint(0))
        await later(DELAY_MS / 4)
      }
      expect(writes.length > 0).toBe(true)
    })

    await it('waits for the end of a stroke that may still be taken back', async () => {
      const { engine, canvas, writes } = await openProject()
      engine.execute(paint(0))
      canvas.stroking = true
      await later()
      expect(writes).toHaveLength(0)
      canvas.stroking = false
      await later()
      expect(writes).toHaveLength(1)
    })

    await it('flush writes at once, once, and also a map left behind', async () => {
      const { controller, engine, saver, writes } = await openProject()
      engine.execute(paint(2))
      await controller.ensureForMap('/game/game-project.json', 'b')
      engine.execute(paint(3))
      saver.flush()
      expect(writes.map((w) => [w.path, tilesOf(w.map)])).toStrictEqual([
        ['/game/maps/a.json', [2]],
        ['/game/maps/b.json', [3]],
      ])
      await later()
      expect(writes).toHaveLength(2)
    })

    await it('has nothing left after a flush in a stroke, nor of a closed map a peer just edited', async () => {
      const { engine, canvas, saver, writes } = await openProject()
      canvas.stroking = true
      engine.execute(paint(2))
      saver.markEdited('b')
      saver.flush()
      expect(saver.unsaved).toBe(null)
      expect(writes.map((w) => w.path)).toStrictEqual(['/game/maps/a.json', '/game/maps/b.json'])
      await later()
      expect(writes).toHaveLength(2)
    })

    await it('says once that saving failed, and saves when it works again', async () => {
      const { engine, saver, disk, errors, writes } = await openProject()
      disk.fails = true
      engine.execute(paint(2))
      saver.flush()
      saver.flush()
      expect(errors).toStrictEqual(['edits'])
      expect(saver.unsaved).toBe('a')
      disk.fails = false
      saver.flush()
      expect(saver.unsaved).toBe(null)
      expect(tilesOf(writes[0]?.map)).toStrictEqual([2])
    })

    await it('leaves a map of the next project alone, and tells its own failure', async () => {
      const { engine, saver, disk, errors, writes } = await openProject()
      disk.fails = true
      engine.execute(paint(2))
      saver.flush()
      saver.forget()
      expect(saver.unsaved).toBe(null)
      disk.fails = false
      saver.flush()
      expect(writes).toHaveLength(0)
      disk.fails = true
      engine.execute(paint(3))
      saver.flush()
      expect(errors).toStrictEqual(['edits', 'edits'])
    })

    await it('does not bring back the file of a deleted map', async () => {
      const { engine, project, saver, errors, writes } = await openProject()
      engine.execute(paint(2))
      project.delete('a')
      saver.flush()
      expect(writes).toHaveLength(0)
      expect(errors).toHaveLength(0)
    })
  })
}
