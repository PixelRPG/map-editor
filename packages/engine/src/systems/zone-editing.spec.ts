/**
 * The tools on zones, driven the way a finger drives them: through the
 * pointer events of the engine bus, with the real session, the real undo
 * stack and a map of 8 × 4 cells of 16 px at zoom 1.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type Actor,
  type Entity,
  EventEmitter,
  type GraphicsGroup,
  type Scene,
  TileMap,
  type Vector,
  type World,
} from 'excalibur'

import { type Command, EditZoneCommand, PaintZoneCommand } from '../commands/index.ts'
import { DragIntentComponent, EditorModeComponent, type EditorTool, MapEditorComponent } from '../components/index.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { EditorSession } from '../engine/editor-session.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { RegionGraphic } from '../services/region-graphic.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import { zoneCellsWithin } from '../services/zone-cells.ts'
import type { MapData, ZoneRun } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import type { SubscriptionScope } from '../utils/subscription-scope.ts'
import { TileEditorSystem } from './tile-editor.system.ts'

type Cell = [x: number, y: number]

function open() {
  const map = {
    id: 'field',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: 8,
    rows: 4,
    layers: [{ id: 'l1', name: 'Layer 1', visible: true, plane: 'ground', locked: false }],
    objectPlacements: [],
    zones: [
      { id: 'pond', name: 'Pond', cells: [[1, 0, 2]] },
      { id: 'wood', name: 'Wood', cells: [[1, 5, 7]] },
    ],
  } as unknown as MapData
  const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: 8, rows: 4 })
  tileMap.addComponent(new TileMapPlaneComponent('ground'))
  tileMap.addComponent(new MapEditorComponent())
  const entities: Entity[] = [tileMap]
  const scene = Object.create(MapScene.prototype) as MapScene
  const engine = {
    currentScene: scene as Scene,
    input: { pointers: { primary: new EventEmitter() } },
    screen: { screenToWorldCoordinates: (point: Vector) => point, getWorldBounds: () => null },
  }
  Object.assign(scene, {
    engine,
    camera: { zoom: 1 },
    physics: { config: {} },
    entityLibrary: [],
    mapResource: {
      mapData: map,
      tileMaps: () => [tileMap],
      getTileMapForPlane: () => tileMap,
      getFirstLayerId: () => 'l1',
      getAllSpriteSetResources: () => new Map(),
      getSpriteSetResource: () => undefined,
      refreshTileSolidFromEditor: () => {},
    },
    add: (entity: Entity) => entities.push(entity),
    world: { entityManager: { entities } },
  })

  const events = new EventEmitter<EngineEventMap>()
  const session = new EditorSession(() => scene, events)
  const history = new CommandHistory(() => scene, events)
  const commands: Command[] = []
  events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => commands.push(command))
  SessionState.set(scene, new EditorModeComponent())
  const system = new TileEditorSystem(events)
  system.onInitialize({} as World, scene)

  const at = ([x, y]: Cell) => ({ screenPos: { x: x * 16 + 8, y: y * 16 + 8 } }) as never
  const down = (cell: Cell) => events.emit(EngineEvent.POINTER_DRAG_START, at(cell))
  const move = (cell: Cell) => events.emit(EngineEvent.POINTER_DRAG_MOVE, at(cell))
  const up = (cancelled = false) => events.emit(EngineEvent.POINTER_DRAG_END, { cancelled } as never)
  const actor = (name: string) => entities.find((entity) => entity.name === name) as Actor | undefined
  return {
    map,
    session,
    history,
    events,
    commands,
    system,
    scene,
    tap: (cell: Cell) => events.emit(EngineEvent.POINTER_TAP, at(cell)),
    hold: (cell: Cell) => events.emit(EngineEvent.POINTER_LONG_PRESS, at(cell)),
    down,
    move,
    up,
    drag: (...cells: Cell[]) => {
      down(cells[0])
      for (const cell of cells.slice(1)) move(cell)
      up()
    },
    intent: () => SessionState.get(scene, DragIntentComponent)?.intent,
    cells: (id: string) => map.zones?.find((zone) => zone.id === id)?.cells,
    use: (tool: EditorTool, zoneId: string | null = 'pond') => {
      session.activeTool = tool
      session.activeZone = { zoneId }
    },
    paintAsPeer: (zoneId: string | null, cells: ZoneRun[]) =>
      history.applyRemote({
        command: new PaintZoneCommand({ zoneId, cells, previous: zoneCellsWithin(map, cells) }),
        direction: 'apply',
      }),
    deleteZone: (id: string) => {
      const index = map.zones?.findIndex((zone) => zone.id === id) ?? -1
      const zone = map.zones?.[index]
      if (!zone) throw new Error(`no zone ${id}`)
      return new EditZoneCommand({
        zoneId: id,
        before: { name: zone.name },
        after: null,
        removed: { index, cells: zone.cells },
      })
    },
    overlayShown: () => actor('zone-overlay')?.graphics.isVisible ?? false,
    strokeShown: () => actor('zone-stroke')?.graphics.isVisible ?? false,
    regions: () =>
      (actor('zone-overlay')?.graphics.current as GraphicsGroup).members.map(
        (member) => (member as unknown as { graphic: RegionGraphic }).graphic,
      ),
  }
}

export default async () => {
  await describe('Zone editing: the tools', async () => {
    await it('paints with a tap, also on a locked layer', async () => {
      const t = open()
      t.map.layers[0].locked = true
      t.use('pencil')
      t.tap([3, 1])
      expect(t.cells('pond')).toStrictEqual([[1, 0, 3]])
      t.drag([0, 2], [1, 2])
      expect(t.cells('pond')).toStrictEqual([
        [1, 0, 3],
        [2, 0, 1],
      ])
    })

    await it('makes one undo step of a drag, without gaps, and takes cells from another zone', async () => {
      const t = open()
      t.use('pencil')
      t.drag([3, 1], [7, 1], [3, 1])
      expect(t.commands.length).toBe(1)
      expect(t.cells('pond')).toStrictEqual([[1, 0, 7]])
      expect(t.cells('wood')).toStrictEqual([])
      t.history.undo()
      expect(t.cells('pond')).toStrictEqual([[1, 0, 2]])
      expect(t.cells('wood')).toStrictEqual([[1, 5, 7]])
      expect(t.session.activeZone).toStrictEqual({ zoneId: 'pond' })
    })

    await it('leaves nothing behind when a second finger lands', async () => {
      const t = open()
      const before = JSON.stringify(t.map)
      t.use('pencil')
      t.down([3, 1])
      t.move([4, 2])
      expect(t.strokeShown()).toBe(true)
      expect(JSON.stringify(t.map)).toBe(before)
      t.up(true)
      expect(t.strokeShown()).toBe(false)
      expect(JSON.stringify(t.map)).toBe(before)
      expect(t.history.canUndo()).toBe(false)
      expect(t.intent()).toBe('pan')
    })

    await it('makes no command when nothing would change', async () => {
      const t = open()
      t.use('pencil')
      t.drag([0, 1], [2, 1])
      t.use('fill')
      t.tap([1, 1])
      t.use('eraser')
      t.tap([0, 3])
      expect(t.commands.length).toBe(0)
    })

    await it('erases from every zone, and needs none armed', async () => {
      const t = open()
      t.use('eraser', null)
      t.drag([2, 1], [5, 1])
      expect(t.commands.length).toBe(1)
      expect((t.commands[0] as PaintZoneCommand).payload.cells).toStrictEqual([
        [1, 2, 2],
        [1, 5, 5],
      ])
      expect(t.cells('pond')).toStrictEqual([[1, 0, 1]])
      expect(t.cells('wood')).toStrictEqual([[1, 6, 7]])
    })

    await it('fills the inside of a ring, and another zone as a whole', async () => {
      const t = open()
      t.paintAsPeer('pond', [
        [0, 0, 2],
        [1, 0, 0],
        [2, 0, 2],
      ])
      t.paintAsPeer(null, [[1, 1, 1]])
      t.use('fill')
      t.tap([1, 1])
      expect((t.commands[0] as PaintZoneCommand).payload.cells).toStrictEqual([[1, 1, 1]])
      t.tap([6, 1])
      expect(t.cells('wood')).toStrictEqual([])
      expect(t.commands.length).toBe(2)
    })

    await it('arms the zone under the finger with Pick and with a long press', async () => {
      const t = open()
      t.use('eyedropper', null)
      t.tap([6, 1])
      expect(t.session.activeZone).toStrictEqual({ zoneId: 'wood' })
      t.use('pencil', 'wood')
      t.hold([0, 1])
      expect(t.session.activeZone).toStrictEqual({ zoneId: 'pond' })
      t.hold([0, 3])
      expect(t.session.activeZone).toStrictEqual({ zoneId: 'pond' })
    })

    await it('pans with Paint while no zone is armed, and a tap does nothing', async () => {
      const t = open()
      t.use('pencil', null)
      t.down([3, 1])
      expect(t.intent()).toBe('pan')
      t.up()
      t.tap([3, 1])
      expect(t.commands.length).toBe(0)
      t.use('pencil')
      t.down([3, 1])
      expect(t.intent()).toBe('stroke')
    })

    await it('writes nothing to the map and sends nothing when a zone is chosen', async () => {
      const t = open()
      const before = JSON.stringify(t.map)
      t.use('eyedropper')
      t.tap([6, 1])
      t.session.activeZone = null
      expect(JSON.stringify(t.map)).toBe(before)
      expect(t.commands.length).toBe(0)
    })

    await it('paints tiles again once a tile is armed', async () => {
      const t = open()
      t.use('pencil')
      t.session.activeTile = 1
      t.tap([3, 1])
      expect(t.cells('pond')).toStrictEqual([[1, 0, 2]])
      expect(t.commands.map(({ kind }) => kind)).toStrictEqual(['tile.paint'])
    })
  })

  await describe('Zone editing: what happens during a drag', async () => {
    await it('takes a cell from the peer who painted it meanwhile, and gives it back on undo', async () => {
      const t = open()
      t.use('pencil')
      t.down([3, 1])
      t.move([4, 1])
      t.paintAsPeer('wood', [[1, 4, 4]])
      t.up()
      expect(t.cells('pond')).toStrictEqual([[1, 0, 4]])
      t.history.undo()
      expect(t.cells('wood')).toStrictEqual([[1, 4, 7]])
    })

    await it('drops the stroke when a peer deletes the zone, and leaves none armed', async () => {
      const t = open()
      t.use('pencil')
      t.down([3, 1])
      t.history.applyRemote({ command: t.deleteZone('pond'), direction: 'apply' })
      expect(t.strokeShown()).toBe(false)
      expect(t.session.activeZone).toStrictEqual({ zoneId: null })
      t.move([4, 1])
      t.up()
      expect(t.commands.length).toBe(0)
      expect(t.overlayShown()).toBe(true)
    })

    await it('leaves none armed after the undo that takes the zone away', async () => {
      const t = open()
      t.history.execute(new EditZoneCommand({ zoneId: 'hill', before: null, after: { name: 'Hill' } }))
      t.use('pencil', 'hill')
      t.history.undo()
      expect(t.session.activeZone).toStrictEqual({ zoneId: null })
    })

    await it('keeps the stroke when a test run begins, and shows the zones after it', async () => {
      const t = open()
      t.use('pencil')
      t.down([3, 1])
      applyRuntimeMode(t.scene, true)
      expect(t.overlayShown()).toBe(false)
      expect(t.strokeShown()).toBe(false)
      t.up()
      expect(t.cells('pond')).toStrictEqual([[1, 0, 3]])
      applyRuntimeMode(t.scene, false)
      expect(t.overlayShown()).toBe(true)
      expect(t.session.activeZone).toStrictEqual({ zoneId: 'pond' })
    })

    await it('keeps the stroke when a tile is armed', async () => {
      const t = open()
      t.use('pencil')
      t.down([3, 1])
      t.session.activeTile = 1
      t.move([4, 1])
      t.up()
      expect(t.cells('pond')).toStrictEqual([[1, 0, 3]])
      expect(t.commands.length).toBe(1)
      expect(t.overlayShown()).toBe(false)
    })

    await it('hears nothing more once the map is closed', async () => {
      const t = open()
      t.use('pencil')
      t.down([3, 1])
      t.system.dispose()
      t.up()
      t.paintAsPeer('pond', [[0, 0, 0]])
      expect(t.commands.length).toBe(0)
      expect(t.regions()[0].cells.length).toBe(3)
      // The bus outlives the map, so a handler left on it would stay for good.
      const { zones } = t.system as unknown as { zones: { subscriptions: SubscriptionScope } }
      expect(zones.subscriptions.size).toBe(0)
    })
  })

  await describe('Zone editing: the overlay', async () => {
    await it('shows the zones only while they are edited', async () => {
      const t = open()
      expect(t.overlayShown()).toBe(false)
      t.use('pencil')
      expect(t.overlayShown()).toBe(true)
      expect(t.regions().map((region) => region.cells.length)).toStrictEqual([3, 3])
      t.session.activeZone = null
      expect(t.overlayShown()).toBe(false)
    })

    await it('builds only the zone that changed, whoever changed it', async () => {
      const t = open()
      t.use('pencil')
      const [pond, wood] = t.regions()
      t.tap([3, 1])
      expect(t.regions()[0]).not.toBe(pond)
      expect(t.regions()[0].cells.length).toBe(4)
      expect(t.regions()[1]).toBe(wood)
      const grown = t.regions()[0]
      t.paintAsPeer('wood', [[0, 7, 7]])
      expect(t.regions()[0]).toBe(grown)
      expect(t.regions()[1].cells.length).toBe(4)
      t.history.undo()
      expect(t.regions()[0].cells.length).toBe(3)
    })

    await it('outlines the armed zone and no other', async () => {
      const t = open()
      const outlined = () => t.regions().map((region) => (region as unknown as { lines: unknown[] }).lines.length > 0)
      t.use('pencil')
      expect(outlined()).toStrictEqual([true, false])
      t.hold([6, 1])
      expect(outlined()).toStrictEqual([false, true])
      t.session.activeZone = { zoneId: null }
      expect(outlined()).toStrictEqual([false, false])
    })

    await it('builds no zone during a drag', async () => {
      const t = open()
      t.use('pencil')
      const before = t.regions()
      t.down([3, 1])
      t.move([4, 1])
      expect(t.regions()).toStrictEqual(before)
    })

    await it('hides when the last cell is gone', async () => {
      const t = open()
      t.use('eraser', null)
      t.drag([0, 1], [7, 1])
      expect(t.overlayShown()).toBe(false)
      t.history.undo()
      expect(t.overlayShown()).toBe(true)
    })
  })
}
