/**
 * What else may happen while a finger draws: undo, redo, a test run, another
 * tool, another map, a peer. The stroke becomes its own step first, and then
 * the other thing happens. A peer's edit goes in under the stroke instead.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Entity, EventEmitter, type Scene, TileMap, type Vector, type World } from 'excalibur'

import { type Command, EditZoneCommand, PaintCellsCommand } from '../commands/index.ts'
import {
  DragIntentComponent,
  EditorModeComponent,
  MapEditorComponent,
  UndoStackComponent,
} from '../components/index.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { EditorSession } from '../engine/editor-session.ts'
import { swapInScene } from '../engine/scene-swap.ts'
import { ZoneOperations } from '../engine/zone-operations.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { getSpritesAt, setSpritesAt } from '../services/map-editor-shadow.service.ts'
import { finishStroke } from '../services/open-stroke.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { TileEditorSystem } from './tile-editor.system.ts'

const COLUMNS = 6

/** One row of six tiles, all sprite 1, with the eraser in hand. A hole reads as `.`. */
function open() {
  const map = {
    id: 'field',
    version: '1.0.0',
    tileWidth: 16,
    tileHeight: 16,
    columns: COLUMNS,
    rows: 1,
    layers: [
      { id: 'l1', name: 'Layer 1', visible: true, plane: 'ground', locked: false },
      { id: 'l2', name: 'Layer 2', visible: true, plane: 'ground', locked: false },
    ],
    objectPlacements: [],
    zones: [{ id: 'pond', name: 'Pond', cells: [] }],
  } as unknown as MapData
  const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: COLUMNS, rows: 1 })
  const editor = new MapEditorComponent()
  tileMap.addComponent(new TileMapPlaneComponent('ground'))
  tileMap.addComponent(editor)
  for (let x = 0; x < COLUMNS; x++) setSpritesAt(editor, x, 0, 'l1', [{ spriteSetId: 's', spriteId: 1 }])
  const entities: Entity[] = [tileMap]
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    engine: {
      currentScene: scene as Scene,
      input: { pointers: { primary: new EventEmitter() } },
      screen: { screenToWorldCoordinates: (point: Vector) => point, getWorldBounds: () => null },
    },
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
    world: { entityManager: { entities }, clearSystems: () => {} },
  })

  const events = new EventEmitter<EngineEventMap>()
  const session = new EditorSession(() => scene, events)
  const history = new CommandHistory(() => scene, events)
  const sent: Command[] = []
  events.on(EngineEvent.COMMAND_EXECUTED, ({ command }) => sent.push(command))
  SessionState.set(scene, new EditorModeComponent())
  const system = new TileEditorSystem(events)
  system.onInitialize({} as World, scene)
  session.activeTool = 'eraser'

  const at = (x: number) => ({ screenPos: { x: x * 16 + 8, y: 8 } }) as never
  const down = (x: number) => events.emit(EngineEvent.POINTER_DRAG_START, at(x))
  const move = (x: number) => events.emit(EngineEvent.POINTER_DRAG_MOVE, at(x))
  const up = (cancelled = false) => events.emit(EngineEvent.POINTER_DRAG_END, { cancelled } as never)
  const cell = (x: number) => getSpritesAt(editor, x, 0, 'l1').map(({ spriteId }) => spriteId)
  const paint = (x: number, spriteId: number) =>
    new PaintCellsCommand({
      layerId: 'l1',
      cells: [
        {
          tileX: x,
          tileY: 0,
          sprites: [{ spriteSetId: 's', spriteId }],
          previousSprites: [...getSpritesAt(editor, x, 0, 'l1')],
        },
      ],
    })
  return {
    map,
    scene,
    session,
    history,
    sent,
    down,
    move,
    up,
    paint,
    erase: (from: number, to: number) => {
      down(from)
      move(to)
      up()
    },
    row: () => Array.from({ length: COLUMNS }, (_, x) => cell(x).join('+') || '.').join(''),
    steps: () => SessionState.get(scene, UndoStackComponent)?.commands.length ?? 0,
    intent: () => SessionState.get(scene, DragIntentComponent)?.intent,
    pond: () => map.zones?.find(({ id }) => id === 'pond')?.cells,
  }
}

export default async () => {
  await describe('A stroke in progress: undo and redo', async () => {
    await it('undo takes back the stroke and keeps the step before it', async () => {
      const t = open()
      t.erase(0, 0)
      t.down(2)
      t.move(3)
      expect(t.row()).toBe('.1..11')
      t.history.undo()
      expect(t.row()).toBe('.11111')
      t.move(4)
      t.up()
      expect(t.row()).toBe('.11111')
      t.history.redo()
      expect(t.row()).toBe('.1..11')
      t.history.undo()
      t.history.undo()
      expect(t.row()).toBe('111111')
    })

    await it('redo does nothing after a stroke, and the stroke stays', async () => {
      const t = open()
      t.erase(0, 0)
      t.history.undo()
      t.down(2)
      expect(t.history.redo()).toBe(false)
      t.up()
      expect(t.row()).toBe('11.111')
      expect(t.history.canRedo()).toBe(false)
      t.history.undo()
      expect(t.row()).toBe('111111')
    })

    await it('undo by the assistant leaves the stroke alone', async () => {
      const t = open()
      t.erase(0, 1)
      t.down(1)
      t.move(3)
      t.history.undo('assistant')
      expect(t.row()).toBe('11..11')
      t.move(4)
      t.up()
      expect(t.row()).toBe('11...1')
      t.history.undo()
      expect(t.row()).toBe('111111')
    })
  })

  await describe('A stroke in progress: what ends it', async () => {
    const ends: Record<string, (t: ReturnType<typeof open>) => unknown> = {
      'a test run': (t) => applyRuntimeMode(t.scene, true),
      'another tool': (t) => {
        t.session.activeTool = 'select'
      },
      'another layer': (t) => {
        t.session.activeLayer = 'l2'
      },
      'another brush': (t) => {
        t.session.activeTile = 2
      },
      'zone editing': (t) => {
        t.session.activeZone = { zoneId: 'pond' }
      },
      'an own edit': (t) =>
        t.history.execute(new EditZoneCommand({ zoneId: 'hill', before: null, after: { name: 'Hill' } })),
      'leaving the map': (t) =>
        swapInScene(
          {
            scenes: { field: t.scene },
            currentSceneName: 'field',
            addScene: () => {},
            removeScene: () => {},
            goToScene: async () => {},
          },
          'cave',
          {} as Scene,
        ),
    }
    for (const [name, end] of Object.entries(ends)) {
      await it(`${name} keeps it as one step, and the finger draws no more`, async () => {
        const t = open()
        t.down(1)
        t.move(2)
        await end(t)
        expect(t.sent[0]?.kind).toBe(PaintCellsCommand.KIND)
        expect(t.intent()).toBe('spent')
        t.move(4)
        t.up()
        expect(t.row()).toBe('1..111')
        expect(t.sent.filter(({ kind }) => kind === PaintCellsCommand.KIND).length).toBe(1)
        expect(t.intent()).toBe('pan')
      })
    }

    await it('goes on when the same tool, layer and brush are set again', async () => {
      const t = open()
      t.session.activeTile = 2
      t.session.activeLayer = 'l1'
      t.down(1)
      t.session.activeTool = 'eraser'
      t.session.activeLayer = 'l1'
      t.session.activeTile = 2
      t.move(2)
      t.up()
      expect(t.steps()).toBe(1)
      expect(t.row()).toBe('1..111')
    })

    await it('a second finger still takes it back', async () => {
      const t = open()
      t.down(1)
      t.move(2)
      t.up(true)
      expect(t.row()).toBe('111111')
      expect(t.steps()).toBe(0)
    })

    await it('saving makes a step of it and lets it go on', async () => {
      const t = open()
      t.down(1)
      finishStroke(t.scene, { goOn: true })
      expect(t.steps()).toBe(1)
      t.move(2)
      t.up(true)
      expect(t.row()).toBe('1.1111')
      expect(t.intent()).toBe('pan')
    })
  })

  await describe('A stroke in progress: somebody else edits', async () => {
    await it('a peer’s paint goes in under it and comes back with undo', async () => {
      const t = open()
      t.down(1)
      t.move(2)
      t.history.applyRemote({ command: t.paint(2, 7), direction: 'apply' })
      t.history.applyRemote({ command: t.paint(5, 7), direction: 'apply' })
      expect(t.row()).toBe('1..117')
      t.move(3)
      t.up()
      expect(t.row()).toBe('1...17')
      t.history.undo()
      expect(t.row()).toBe('117117')
    })

    await it('a second finger leaves the peer’s paint', async () => {
      const t = open()
      t.down(2)
      t.history.applyRemote({ command: t.paint(2, 7), direction: 'apply' })
      t.up(true)
      expect(t.row()).toBe('117111')
    })

    await it('a peer’s undo goes in under it too', async () => {
      const t = open()
      const peer = t.paint(2, 7)
      t.history.applyRemote({ command: peer, direction: 'apply' })
      t.down(2)
      t.history.applyRemote({ command: peer, direction: 'revert' })
      t.up()
      expect(t.row()).toBe('11.111')
      t.history.undo()
      expect(t.row()).toBe('111111')
    })

    await it('is dropped when a peer takes its layer away', async () => {
      const t = open()
      t.down(1)
      const gone = { kind: 'test', payload: {}, label: '', revert() {}, apply: () => void t.map.layers.shift() }
      t.history.applyRemote({ command: gone as unknown as Command, direction: 'apply' })
      t.move(2)
      t.up()
      expect(t.sent.length).toBe(0)
    })

    await it('an edit by the assistant comes after it, and the finger draws on', async () => {
      const t = open()
      t.down(1)
      t.history.execute(t.paint(1, 7), 'assistant')
      t.move(2)
      t.up()
      expect(t.row()).toBe('17.111')
      t.history.undo()
      t.history.undo()
      t.history.undo()
      expect(t.row()).toBe('111111')
    })
  })

  await describe('A stroke in progress: zones', async () => {
    const draw = () => {
      const t = open()
      t.session.activeTool = 'pencil'
      t.session.activeZone = { zoneId: 'pond' }
      t.down(1)
      t.move(2)
      return t
    }

    await it('follows the same rule', async () => {
      const t = draw()
      t.history.undo()
      expect(t.pond()).toStrictEqual([])
      t.history.redo()
      expect(t.pond()).toStrictEqual([[0, 1, 2]])

      const u = draw()
      applyRuntimeMode(u.scene, true)
      expect(u.pond()).toStrictEqual([[0, 1, 2]])

      const v = draw()
      v.session.activeTile = 2
      expect(v.pond()).toStrictEqual([[0, 1, 2]])
    })

    await it('comes back with a zone that was deleted meanwhile', async () => {
      const t = draw()
      const zones = new ZoneOperations(
        () => t.scene,
        (command) => t.history.execute(command),
      )
      zones.remove('pond')
      t.history.undo()
      expect(t.pond()).toStrictEqual([[0, 1, 2]])
    })
  })
}
