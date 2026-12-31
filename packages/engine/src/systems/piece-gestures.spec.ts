/**
 * A piece of the map or a thing by hand: the frame of the mouse, the held
 * finger, the thing under the mouse, and what still moves the view. From the pointer to the map, with the systems a
 * map really has.
 */

import { describe, expect, it } from '@gjsify/unit'
import {
  type Actor,
  type Entity,
  EventEmitter,
  Graphic,
  type GraphicsGroup,
  PointerButton,
  PointerType,
  type Scene,
  type Vector,
  type World,
} from 'excalibur'

// First, so that the commands are there before the scene that needs them.
import '../commands/index.ts'
import type { EditorTool } from '../components/index.ts'
import { EditorModeComponent, MapCursorComponent } from '../components/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { EditOperations } from '../engine/edit-operations.ts'
import { EditorSession } from '../engine/editor-session.ts'
import type { LayerOperations } from '../engine/layer-operations.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap, type MapCursorAsk } from '../types/index.ts'
import { whatLiesAt } from '../services/what-lies-there.ts'
import { SessionState } from '../utils/session-state.ts'
import { CameraControlSystem } from './camera-control.system.ts'
import { PointerGestureSystem } from './pointer-gesture.system.ts'
import { TileEditorSystem } from './tile-editor.system.ts'

class Picture extends Graphic {
  protected _drawImage(): void {}
  clone(): Picture {
    return new Picture({ width: 16, height: 16 })
  }
}

/** The border of the Select tool is drawn on a canvas. */
const DOM_AVAILABLE = typeof document !== 'undefined'

type Hand = 'mouse' | 'middle' | 'right' | 'finger'

/** Eight by four tiles: `ab` on the grass at 1,1 with `c` at hero height over `a`, and a sign at 4,1. */
async function openMap(tool: EditorTool, change: (map: MapData) => void = () => {}) {
  const tile = (x: number, y: number, spriteId: number) => ({ x, y, spriteSetId: 'tiles', spriteId })
  const mapData = {
    id: 'field',
    name: 'Field',
    version: '1.0.0',
    columns: 8,
    rows: 4,
    tileWidth: 16,
    tileHeight: 16,
    spriteSets: [{ id: 'tiles', path: '../tiles.json', type: 'spriteset', firstGid: 1 }],
    objectPlacements: [{ id: 'sign', layerId: 'grass', tileX: 4, tileY: 1, defId: 'sign' }],
    layers: [
      { id: 'grass', name: 'Grass', visible: true, plane: 'ground', sprites: [tile(1, 1, 1), tile(2, 1, 2)] },
      { id: 'walls', name: 'Walls', visible: true, plane: 'hero', sprites: [tile(1, 1, 3)] },
    ],
  } as unknown as MapData
  change(mapData)
  const spriteSet = {
    data: { id: 'tiles', sprites: Array.from({ length: 10 }, (_, id) => ({ id })) },
    sprites: Array.from({ length: 10 }, () => new Picture({ width: 16, height: 16 })),
    animations: {},
    hasHoles: () => false,
  } as unknown as SpriteSetResource
  const mapResource = new MapResource('maps/field.json', {
    headless: true,
    mapData,
    preloadedSpriteSets: new Map([['tiles', spriteSet]]),
  })
  await mapResource.load()

  const down = new Map<number, boolean>()
  const pointers = Object.assign(new EventEmitter(), {
    currentFramePointerDown: down,
    isDown: (id: number) => down.get(id) ?? false,
  })
  let leave = () => {}
  const entities: Entity[] = []
  const scene = Object.create(MapScene.prototype) as MapScene
  const camera = { zoom: 1, x: 0, y: 0 }
  Object.assign(scene, {
    engine: {
      currentScene: scene as Scene,
      canvas: {
        addEventListener: (_name: 'pointerleave', left: () => void) => {
          leave = left
        },
        removeEventListener: () => {},
      },
      input: { pointers: Object.assign(pointers, { primary: pointers }) },
      screen: {
        events: new EventEmitter(),
        resolution: { width: 128, height: 64 },
        pixelRatio: 1,
        contentAreaOffset: { x: 0, y: 0 },
        screenToWorldCoordinates: (point: Vector) => point,
        worldToScreenCoordinates: (point: Vector) => point,
        getWorldBounds: () => null,
      },
    },
    camera,
    physics: { config: {} },
    entityLibrary: ['sign', 'chest'].map((id) => ({ id, name: id, components: [] })),
    mapResource,
    add: (entity: Entity) => void entities.push(entity),
    world: {
      entityManager: { entities },
      remove: (entity: Entity) => void entities.splice(entities.indexOf(entity), 1),
      clearSystems: () => {},
    },
  })
  mapResource.addToScene(scene)

  const events = new EventEmitter<EngineEventMap>()
  const session = new EditorSession(() => scene, events)
  const history = new CommandHistory(() => scene, events)
  SessionState.set(scene, new EditorModeComponent())
  for (const system of [
    new PointerGestureSystem(events),
    new TileEditorSystem(events),
    new CameraControlSystem(events, mapResource),
  ]) {
    system.onInitialize({} as World, scene)
  }
  session.activeTool = tool
  session.activeTile = 5

  // What the maker does with what was taken.
  const heard: string[] = []
  events.on(EngineEvent.TILE_PICKED, ({ localSpriteId }) => void heard.push(`tile ${localSpriteId}`))
  events.on(
    EngineEvent.PLACEMENT_CONTEXT_REQUESTED,
    ({ placementId, held }) => void heard.push(`${held ? 'held ' : ''}menu ${placementId}`),
  )
  const ground: string[] = []
  events.on(EngineEvent.GROUND_CONTEXT_REQUESTED, ({ layerId, coords, spriteId }) => {
    ground.push(`${layerId} ${coords.x},${coords.y}: ${spriteId}`)
  })
  events.on(EngineEvent.PIECE_TAKEN, ({ stamp, things, atLimit }) => {
    heard.push(stamp ? `${stamp.columns}x${stamp.rows}` : 'nothing', `${things} things`)
    if (atLimit) heard.push('at the limit')
    if (!stamp) return
    session.activeStamp = stamp
    session.activeTool = 'pencil'
  })

  events.on(EngineEvent.MAP_EDGE_DRAGGED, ({ change }) => {
    const sides = Object.entries(change).filter(([, tiles]) => tiles !== 0)
    heard.push(sides.map(([side, tiles]) => `${side} ${tiles}`).join())
  })
  events.on(EngineEvent.THING_NOT_ERASED, ({ placementId }) => void heard.push(`${placementId} stays`))

  const edits = new EditOperations({
    activeScene: () => scene,
    session,
    layers: { isLocked: () => false } as unknown as LayerOperations,
    assistant: { isPaused: () => false, isActive: () => false, flashTile: () => {} },
    events,
    execute: (command, origin) => history.execute(command, origin),
  })
  events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, ({ placementId, coords }) => {
    edits.movePlacement(placementId, coords.x, coords.y)
  })
  const opened: string[] = []
  events.on(EngineEvent.PLACEMENT_SELECTED, ({ placementId, quiet }) => {
    if (placementId && !quiet) opened.push(placementId)
  })
  let sent = 0
  events.on(EngineEvent.COMMAND_EXECUTED, () => void sent++)
  let grip = 'none'
  events.on(EngineEvent.PLACEMENT_GRIP_CHANGED, (now) => {
    grip = now.grip
  })

  const at = (x: number, y: number) => ({ x: x * 16 + 8, y: y * 16 + 8 })
  const event = (hand: Hand, x: number, y: number, pointerId = 0) => ({
    pointerId,
    screenPos: at(x, y),
    pointerType: hand === 'finger' ? PointerType.Touch : PointerType.Mouse,
    button: { middle: PointerButton.Middle, right: PointerButton.Right }[hand as string] ?? PointerButton.Left,
  })
  const press = (hand: Hand, x: number, y: number, pointerId = 0) => {
    down.set(pointerId, true)
    pointers.emit('down', event(hand, x, y, pointerId) as never)
  }
  const hold = (x: number, y: number) => {
    press('finger', x, y)
    events.emit(EngineEvent.POINTER_LONG_PRESS, { screenPos: at(x, y) })
  }
  const move = (hand: Hand, x: number, y: number, pointerId = 0) =>
    pointers.emit('move', event(hand, x, y, pointerId) as never)
  const lift = (hand: Hand, x: number, y: number, pointerId = 0) => {
    down.set(pointerId, false)
    pointers.emit('up', event(hand, x, y, pointerId) as never)
  }
  const key = (ask: MapCursorAsk) => {
    const view = { left: 0, top: 0, width: 128, height: 64 }
    events.emit(EngineEvent.MAP_CURSOR_KEY, { view, ...ask } as EngineEventMap[EngineEvent.MAP_CURSOR_KEY])
  }
  const cursor = () => {
    const at = SessionState.get(scene, MapCursorComponent)
    return at?.shown ? `${at.x},${at.y}` : null
  }
  return {
    session,
    history,
    key,
    cursor,
    /** Put the cursor on a tile, without Shift. */
    goTo: (x: number, y: number) => {
      key({ kind: 'show' })
      const [fromX, fromY] = (cursor() ?? '').split(',').map(Number)
      key({ kind: 'step', dx: x - fromX, dy: y - fromY, held: false })
    },
    step: (dx: number, dy: number, held = false) => key({ kind: 'step', dx, dy, held }),
    lies: (x: number, y: number) => {
      const { tile, thing } = whatLiesAt(scene, { x, y })
      return `${tile?.spriteId ?? '-'} ${thing?.id ?? '-'}`
    },
    ring: () => entities.find(({ name }) => name === 'map-cursor') as Actor,
    heard,
    ground,
    press,
    hold,
    move,
    lift,
    leave: () => leave(),
    drag: (hand: Hand, from: [number, number], to: [number, number]) => {
      press(hand, ...from)
      move(hand, ...to)
      lift(hand, ...to)
    },
    sent: () => sent,
    opened,
    grip: () => grip,
    putBack: () => events.emit(EngineEvent.PLACEMENT_PUT_BACK_REQUESTED, {}),
    things: () => (mapData.objectPlacements ?? []).map(({ id, tileX, tileY }) => `${id} ${tileX},${tileY}`),
    thingGhost: () => {
      const { graphics, pos } = entities.find(({ name }) => name === 'object-place-preview') as Actor
      return graphics.isVisible ? `${pos.x / 16},${pos.y / 16}` : null
    },
    panned: () => camera.x !== 0 || camera.y !== 0,
    framed: () =>
      entities.find(({ name }) => name === 'piece-frame') as unknown as {
        pos: Vector
        graphics: { isVisible: boolean; current: { width: number; height: number } }
      },
    ghost: () => entities.find(({ name }) => name === 'tile-paint-preview') as Actor,
    tiles: (layerId: string) => {
      mapResource.syncShadowToMapData()
      const { sprites = [] } = mapData.layers.find(({ id }) => id === layerId) ?? {}
      return sprites.map(({ x, y, spriteId }) => `${x},${y}:${spriteId}`)
    },
  }
}

export default async () => {
  await describe('the bucket with more than one tile in the hand', async () => {
    const click = (t: Awaited<ReturnType<typeof openMap>>, x: number, y: number) => {
      t.press('mouse', x, y)
      t.lift('mouse', x, y)
    }

    await it('repeats a block of the sheet from where one clicks, also when its first tile is empty', async () => {
      const t = await openMap('fill', (map) => {
        map.columns = 4
        map.rows = 2
        map.layers[0].sprites = []
      })
      t.session.activeStamp = { columns: 2, rows: 1, spriteIds: [0, 6] }
      click(t, 1, 0)
      expect(t.tiles('grass').sort()).toStrictEqual(['0,0:5', '0,1:5', '2,0:5', '2,1:5'])
      expect(t.sent()).toBe(1)
      t.history.undo()
      expect(t.tiles('grass')).toStrictEqual([])
    })

    await it('repeats a piece of the map with all its layers, in the region that was clicked only', async () => {
      const t = await openMap('eyedropper', (map) => {
        map.columns = 6
        map.rows = 2
        map.layers[0].sprites?.push(...[0, 1].map((y) => ({ x: 3, y, spriteSetId: 'tiles', spriteId: 9 })))
      })
      t.drag('mouse', [1, 1], [2, 1])
      t.session.activeTool = 'fill'
      click(t, 4, 0)
      const right = (layer: string) => t.tiles(layer).filter((tile) => Number(tile[0]) > 3)
      expect(right('grass').sort()).toStrictEqual(['4,0:1', '4,1:1', '5,0:2', '5,1:2'])
      expect(right('walls').sort()).toStrictEqual(['4,0:3', '4,1:3'])
      expect(t.tiles('walls').length).toBe(3)
      expect(t.sent()).toBe(1)
    })
  })

  await describe('the ghost of the pencil', async () => {
    const isSeen = (t: Awaited<ReturnType<typeof openMap>>) => t.ghost().graphics.isVisible

    await it('waits under a mouse that let go', async () => {
      const t = await openMap('pencil')
      t.drag('mouse', [0, 3], [2, 3])
      expect(isSeen(t)).toBe(true)
    })

    await it('is under a finger while it is down, and goes with it: after a stroke and after a tap', async () => {
      for (const to of [2, 0]) {
        const t = await openMap('pencil')
        t.press('finger', 0, 3)
        t.move('finger', to, 3)
        expect(isSeen(t)).toBe(true)
        t.lift('finger', to, 3)
        expect(isSeen(t)).toBe(false)
        t.history.undo()
        expect(isSeen(t)).toBe(false)
      }
    })

    await it('does not come back with the last move of a quick finger, which is told after its lift', async () => {
      const t = await openMap('pencil')
      t.press('finger', 0, 3)
      t.lift('finger', 2, 3)
      t.move('finger', 2, 3)
      expect(isSeen(t)).toBe(false)
    })
  })

  await describe('the menu of what lies on the ground', async () => {
    const rightClick = (t: Awaited<ReturnType<typeof openMap>>, x: number, y: number) => {
      t.press('right', x, y)
      t.lift('right', x, y)
    }

    await it('is about the picture one sees on top, and there is none where nothing lies or a thing stands', async () => {
      const t = await openMap('pencil', ({ layers }) => {
        // The lower one of the two comes last in the list.
        layers.reverse()
      })
      for (const [x, y] of [
        [1, 1],
        [2, 1],
        [6, 3],
        [4, 1],
      ])
        rightClick(t, x, y)
      expect(t.ground).toStrictEqual(['walls 1,1: 3', 'grass 2,1: 2'])
      expect(t.heard).toStrictEqual(['menu sign'])
      expect(t.sent()).toBe(0)
    })

    await it('says nothing about a layer that is locked, and nothing about what lies below it', async () => {
      const t = await openMap('select', ({ layers }) => {
        layers[1].locked = true
      })
      rightClick(t, 1, 1)
      rightClick(t, 2, 1)
      expect(t.ground).toStrictEqual(['grass 2,1: 2'])
    })

    await it('comes by the menu key', async () => {
      const t = await openMap('pencil')
      t.goTo(2, 1)
      t.key({ kind: 'menu' })
      expect(t.ground).toStrictEqual(['grass 2,1: 2'])
    })

    await it('comes when a finger that held the cell lifts, and not when it went on to frame a piece', async () => {
      const t = await openMap('select')
      t.hold(2, 1)
      expect(t.ground).toStrictEqual([])
      t.lift('finger', 2, 1)
      expect(t.ground).toStrictEqual(['grass 2,1: 2'])
      t.hold(1, 1)
      t.move('finger', 2, 1)
      t.lift('finger', 2, 1)
      expect(t.ground.length).toBe(1)
      expect(t.heard).toStrictEqual(['2x1', '0 things'])
    })

    await it('stays away with a tool in the hand that a held finger takes the tile for', async () => {
      const t = await openMap('pencil')
      t.hold(2, 1)
      t.lift('finger', 2, 1)
      expect([t.ground, t.heard]).toStrictEqual([[], ['tile 2']])
    })
  })

  await describe('the map with the keys alone', async () => {
    await it('has a cursor from the first key on, in the middle of what one sees, that stays on the map', async () => {
      const t = await openMap('pencil')
      expect(t.cursor()).toBe(null)
      expect(t.ring().graphics.isVisible).toBe(false)
      t.key({ kind: 'show' })
      expect(t.cursor()).toBe('4,2')
      expect(t.ring().graphics.isVisible).toBe(true)
      t.step(-1, 0)
      expect(t.cursor()).toBe('3,2')
      expect(`${t.ring().pos.x},${t.ring().pos.y}`).toBe('48,32')
      for (let i = 0; i < 9; i++) t.step(0, 1)
      expect(t.cursor()).toBe('3,3')
    })

    await it('goes away for a pointer that moves or presses, and comes back where it was', async () => {
      const t = await openMap('pencil')
      t.move('mouse', 6, 0)
      t.goTo(1, 2)
      t.move('mouse', 6, 0)
      expect(t.cursor()).toBe('1,2')
      t.move('mouse', 6, 1)
      expect(t.cursor()).toBe(null)
      expect(t.ring().graphics.isVisible).toBe(false)
      t.step(1, 0)
      expect(t.cursor()).toBe('2,2')
      t.press('finger', 6, 1)
      expect(t.cursor()).toBe(null)
    })

    await it('lays and takes away a tile, one step back each', async () => {
      const t = await openMap('pencil')
      t.goTo(6, 2)
      t.key({ kind: 'press' })
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2', '6,2:4'])
      t.session.activeTool = 'eraser'
      t.key({ kind: 'press' })
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
      t.history.undo()
      t.history.undo()
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
      expect(t.sent()).toBe(2)
    })

    await it('draws a line with Shift, one step back for all of it', async () => {
      const t = await openMap('pencil')
      t.goTo(4, 3)
      t.step(1, 0, true)
      t.step(1, 0, true)
      expect(t.sent()).toBe(0)
      t.key({ kind: 'let-go' })
      expect(t.sent()).toBe(1)
      expect(t.tiles('grass').slice(2)).toStrictEqual(['4,3:4', '5,3:4', '6,3:4'])
      t.step(1, 0)
      expect(t.sent()).toBe(1)
      t.history.undo()
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
    })

    await it('takes a piece with a frame, and lays all of it', async () => {
      const t = await openMap('eyedropper')
      t.goTo(1, 1)
      t.step(1, 0, true)
      t.step(0, 1, true)
      expect(t.framed().graphics.isVisible).toBe(true)
      t.key({ kind: 'let-go' })
      expect(t.framed().graphics.isVisible).toBe(false)
      expect(t.heard).toStrictEqual(['2x2', '0 things'])
      t.goTo(5, 2)
      t.key({ kind: 'press' })
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2', '5,2:1', '6,2:2'])
    })

    await it('picks one tile, and fills', async () => {
      const t = await openMap('eyedropper')
      t.goTo(2, 1)
      t.key({ kind: 'press' })
      expect(t.heard).toStrictEqual(['tile 2'])
      t.session.activeTool = 'fill'
      t.goTo(0, 0)
      t.key({ kind: 'press' })
      expect(t.tiles('grass').length).toBe(32)
      expect(t.sent()).toBe(1)
    })

    await it('only goes on with Shift where the tool has nothing to draw', async () => {
      const t = await openMap('fill')
      t.goTo(0, 0)
      t.step(1, 0, true)
      t.key({ kind: 'let-go' })
      expect(t.cursor()).toBe('1,0')
      expect(t.sent()).toBe(0)
      expect(t.panned()).toBe(false)
    })

    await it('ends a line that a run or a mouse comes between', async () => {
      const t = await openMap('eraser')
      t.goTo(1, 1)
      t.step(1, 0, true)
      t.press('mouse', 7, 3)
      expect(t.sent()).toBe(1)
      expect(t.tiles('grass')).toStrictEqual([])
    })

    await it('opens the menu of the thing below it, and of nothing else', async () => {
      const t = await openMap('pencil')
      t.goTo(4, 1)
      t.key({ kind: 'menu' })
      expect(t.heard).toStrictEqual(['menu sign'])
      t.goTo(5, 1)
      t.key({ kind: 'menu' })
      expect(t.heard).toStrictEqual(['menu sign'])
    })

    await it('says what lies there: the topmost picture and thing of what is shown', async () => {
      const t = await openMap('pencil')
      expect([t.lies(1, 1), t.lies(2, 1), t.lies(4, 1), t.lies(0, 0)]).toStrictEqual(['3 -', '2 -', '- sign', '- -'])
    })

    // The marker of a thing and the border of the Select tool are drawn on a canvas.
    if (DOM_AVAILABLE) {
      await it('places a thing', async () => {
        const t = await openMap('object')
        t.session.objectBrush = 'chest'
        t.goTo(6, 3)
        t.key({ kind: 'press' })
        expect(t.things().length).toBe(2)
        expect(t.things()[1].endsWith('6,3')).toBe(true)
      })

      await it('chooses a thing, and takes it along with Shift', async () => {
        const t = await openMap('select')
        t.goTo(4, 1)
        t.key({ kind: 'press' })
        expect(t.opened).toStrictEqual(['sign'])
        t.step(1, 0, true)
        t.step(0, 1, true)
        expect(t.things()).toStrictEqual(['sign 4,1'])
        t.key({ kind: 'let-go' })
        expect(t.things()).toStrictEqual(['sign 5,2'])
        t.step(0, 1, true)
        t.putBack()
        t.key({ kind: 'let-go' })
        expect(t.things()).toStrictEqual(['sign 5,2'])
      })
    }
  })

  await describe('a frame with the mouse', async () => {
    await it('takes what is in it with Pick, and the next click lays all of it', async () => {
      const t = await openMap('eyedropper')
      t.press('mouse', 2, 2)
      t.move('mouse', 1, 1)
      expect(t.framed().graphics.isVisible).toBe(true)
      t.lift('mouse', 1, 1)
      expect(t.framed().graphics.isVisible).toBe(false)
      expect(t.heard).toStrictEqual(['2x2', '0 things'])
      expect(t.panned()).toBe(false)
      t.press('mouse', 5, 2)
      t.lift('mouse', 5, 2)
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2', '5,2:1', '6,2:2'])
      expect(t.tiles('walls')).toStrictEqual(['1,1:3', '5,2:3'])
      t.history.undo()
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
      expect(t.tiles('walls')).toStrictEqual(['1,1:3'])
    })

    await it('counts the things in it, and says when nothing is there to take', async () => {
      const t = await openMap('eyedropper')
      t.drag('mouse', [5, 0], [6, 3])
      expect(t.heard).toStrictEqual(['nothing', '0 things'])
      expect(t.session.activeTool).toBe('eyedropper')
      // The sign has no picture here, and its marker is drawn on a canvas.
      if (typeof document === 'undefined') return
      t.drag('mouse', [4, 0], [6, 3])
      expect(t.heard).toStrictEqual(['nothing', '0 things', '3x4', '1 things'])
    })

    await it('ends at the edge of the map when the mouse goes on', async () => {
      const t = await openMap('eyedropper')
      t.drag('mouse', [1, 1], [-9, 40])
      expect(t.heard).toStrictEqual(['2x3', '0 things'])
    })

    await it('picks one tile when it stays on one', async () => {
      const t = await openMap('eyedropper')
      t.press('mouse', 1, 1)
      t.move('mouse', 1.4, 1)
      t.lift('mouse', 1.4, 1)
      expect(t.heard).toStrictEqual(['tile 1'])
    })

    await it('moves the view with the middle button', async () => {
      const pick = await openMap('eyedropper')
      pick.drag('middle', [1, 1], [3, 1])
      expect(pick.panned()).toBe(true)
      const paint = await openMap('pencil')
      paint.drag('middle', [1, 1], [3, 1])
      paint.press('middle', 5, 1)
      paint.lift('middle', 5, 1)
      expect(paint.panned()).toBe(true)
      expect(paint.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
      expect([...pick.heard, ...paint.heard]).toStrictEqual([])
    })

    await it('moves the view with Select', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openMap('select')
      t.drag('mouse', [1, 1], [3, 1])
      expect(t.panned()).toBe(true)
      expect(t.heard).toStrictEqual([])
    })
  })

  await describe('a thing with the mouse', async () => {
    if (!DOM_AVAILABLE) return
    const chestOnTop = (map: MapData) =>
      map.objectPlacements?.push({ id: 'chest', layerId: 'walls', tileX: 4, tileY: 1, defId: 'chest' })

    await it('goes along as a ghost and lands on the release, as one step and one edit', async () => {
      const t = await openMap('select')
      t.move('mouse', 4, 1)
      expect(t.grip()).toBe('open')
      t.press('mouse', 4, 1)
      t.move('mouse', 5, 2)
      expect([t.thingGhost(), t.grip()]).toStrictEqual(['5,2', 'closed'])
      t.move('mouse', 6, 3)
      expect(t.thingGhost()).toBe('6,3')
      expect([t.things(), t.sent(), t.session.selectedPlacements]).toStrictEqual([['sign 4,1'], 0, []])
      t.lift('mouse', 6, 3)
      expect([t.things(), t.sent(), t.session.selectedPlacements]).toStrictEqual([['sign 6,3'], 1, ['sign']])
      expect([t.thingGhost(), t.panned()]).toStrictEqual([null, false])
      t.history.undo()
      expect(t.things()).toStrictEqual(['sign 4,1'])
      expect(t.history.undo()).toBe(false)
    })

    await it('stays on the map when the mouse leaves it', async () => {
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 30, -7)
      t.leave()
      expect(t.thingGhost()).toBe('7,0')
      t.lift('mouse', 30, -7)
      expect(t.things()).toStrictEqual(['sign 7,0'])
    })

    await it('is only selected when it comes back to its tile', async () => {
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 6, 1)
      t.move('mouse', 4, 1)
      t.lift('mouse', 4, 1)
      expect([t.things(), t.sent(), t.session.selectedPlacements]).toStrictEqual([['sign 4,1'], 0, ['sign']])
    })

    await it('goes back with Esc, and what the mouse does until the release is nothing', async () => {
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 6, 1)
      t.putBack()
      expect(t.thingGhost()).toBe(null)
      t.move('mouse', 7, 3)
      t.lift('mouse', 7, 3)
      expect([t.things(), t.sent(), t.panned()]).toStrictEqual([['sign 4,1'], 0, false])
      t.drag('mouse', [1, 1], [3, 1])
      expect(t.panned()).toBe(true)
    })

    await it('goes back with a second button, which opens no menu', async () => {
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 6, 1)
      t.press('right', 6, 1)
      t.lift('right', 6, 1)
      t.move('mouse', 7, 1)
      t.lift('mouse', 7, 1)
      expect([t.things(), t.heard, t.panned()]).toStrictEqual([['sign 4,1'], [], false])
    })

    await it('goes back when another tool is taken meanwhile', async () => {
      const t = await openMap('select')
      t.press('mouse', 4, 1)
      t.move('mouse', 6, 1)
      t.session.activeTool = 'pencil'
      t.move('mouse', 7, 1)
      t.lift('mouse', 7, 1)
      expect([t.things(), t.sent()]).toStrictEqual([['sign 4,1'], 0])
    })

    await it('moves the view beside a thing, and with a finger, the middle and the right button on one', async () => {
      const beside = await openMap('select')
      beside.drag('mouse', [3, 1], [6, 1])
      expect([beside.things(), beside.panned()]).toStrictEqual([['sign 4,1'], true])
      for (const hand of ['finger', 'middle', 'right'] as const) {
        const t = await openMap('select')
        t.drag(hand, [4, 1], [6, 1])
        expect([t.things(), t.panned()]).toStrictEqual([['sign 4,1'], true])
      }
    })

    await it('moves the view on a thing that is locked or not to be seen', async () => {
      for (const flag of [{ locked: true }, { visible: false }]) {
        const t = await openMap('select', (map) => Object.assign(map.layers[0], flag))
        t.move('mouse', 4, 1)
        expect(t.grip()).toBe('none')
        t.drag('mouse', [4, 1], [6, 1])
        expect([t.things(), t.panned()]).toStrictEqual([['sign 4,1'], true])
      }
    })

    await it('is the top one of a pile, or the selected one, and leaves other selected things alone', async () => {
      const top = await openMap('select', chestOnTop)
      top.drag('mouse', [4, 1], [6, 1])
      expect(top.things().sort()).toStrictEqual(['chest 6,1', 'sign 4,1'])
      const chosen = await openMap('select', chestOnTop)
      chosen.session.selectedPlacements = ['sign']
      chosen.drag('mouse', [4, 1], [6, 1])
      expect(chosen.things().sort()).toStrictEqual(['chest 4,1', 'sign 6,1'])
      const both = await openMap('select', (map) => {
        chestOnTop(map)
        Object.assign(map.objectPlacements?.[1] ?? {}, { tileX: 5 })
      })
      both.session.selectedPlacements = ['sign', 'chest']
      both.drag('mouse', [4, 1], [4, 3])
      expect(both.things().sort()).toStrictEqual(['chest 5,1', 'sign 4,3'])
      expect(both.session.selectedPlacements).toStrictEqual(['sign'])
    })

    await it('is moved with the mouse after a finger that was never heard to lift', async () => {
      const t = await openMap('select')
      t.hold(4, 1)
      t.press('mouse', 4, 1, 1)
      t.move('mouse', 6, 1, 1)
      t.lift('mouse', 6, 1, 1)
      expect(t.sent()).toBe(1)
    })

    await it('opens its panel on a click, and not when it is moved or shows its menu', async () => {
      const t = await openMap('select')
      t.drag('mouse', [4, 1], [6, 1])
      t.press('right', 6, 1)
      t.lift('right', 6, 1)
      expect(t.opened).toStrictEqual([])
      t.press('mouse', 6, 1)
      t.lift('mouse', 6, 1)
      expect(t.opened).toStrictEqual(['sign'])
    })

    await it('shows its menu with a right click, with every tool, and empty ground none', async () => {
      for (const tool of ['select', 'pencil', 'eraser', 'object'] as const) {
        const t = await openMap(tool)
        t.press('right', 4, 1)
        t.lift('right', 4, 1)
        t.press('right', 1, 2)
        t.lift('right', 1, 2)
        expect([t.heard, t.session.selectedPlacements, t.sent()]).toStrictEqual([['menu sign'], ['sign'], 0])
      }
    })

    await it('is taken by a click with another thing in the hand, which goes on the free tiles', async () => {
      const t = await openMap('object')
      t.session.objectBrush = 'chest'
      t.move('mouse', 5, 2)
      expect(t.thingGhost()).toBe('5,2')
      t.move('mouse', 4, 1)
      expect(t.thingGhost()).toBe(null)
      t.press('mouse', 4, 1)
      t.lift('mouse', 4, 1)
      expect([t.things(), t.session.selectedPlacements, t.sent()]).toStrictEqual([['sign 4,1'], ['sign'], 0])
      t.press('mouse', 5, 2)
      t.lift('mouse', 5, 2)
      expect(t.things()).toHaveLength(2)
    })

    await it('moves with the next click after "Move", whatever tool is taken, unless another is taken first', async () => {
      const t = await openMap('pencil')
      t.session.pendingPlacementMove = 'sign'
      t.move('mouse', 6, 2)
      expect([t.thingGhost(), t.ghost().graphics.isVisible]).toStrictEqual(['6,2', false])
      t.press('mouse', 6, 2)
      t.lift('mouse', 6, 2)
      expect([t.things(), t.tiles('grass')]).toStrictEqual([['sign 6,2'], ['1,1:1', '2,1:2']])
      t.session.pendingPlacementMove = 'sign'
      t.session.activeTool = 'select'
      expect(t.session.pendingPlacementMove).toBe(null)
    })
  })

  await describe('what a click would do', async () => {
    await it('is gone from the map with the mouse, and back with it', async () => {
      const t = await openMap('pencil')
      t.move('mouse', 5, 2)
      expect(t.ghost().graphics.isVisible).toBe(true)
      t.leave()
      expect(t.ghost().graphics.isVisible).toBe(false)
      // A key takes another tool meanwhile.
      t.session.activeTool = 'fill'
      t.session.activeTool = 'pencil'
      expect(t.ghost().graphics.isVisible).toBe(false)
      t.move('mouse', 6, 2)
      expect(t.ghost().graphics.isVisible).toBe(true)
    })
  })

  await describe('a frame with the finger', async () => {
    await it('takes a piece after holding still, with whatever tool', async () => {
      for (const tool of ['select', 'pencil', 'eyedropper', 'eraser'] as const) {
        const t = await openMap(tool)
        t.hold(1, 1)
        expect(t.framed().graphics.isVisible).toBe(true)
        t.move('finger', 2, 1)
        t.lift('finger', 2, 1)
        expect(t.heard.slice(-2)).toStrictEqual(['2x1', '0 things'])
        expect(t.panned()).toBe(false)
        expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
      }
    })

    await it('moves the view when it does not hold still first', async () => {
      const t = await openMap('eyedropper')
      t.drag('finger', [1, 1], [3, 1])
      expect(t.panned()).toBe(true)
      expect(t.heard).toStrictEqual([])
    })

    await it('leaves the hold on a thing to the menu of the thing', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openMap('select')
      t.hold(4, 1)
      t.move('finger', 6, 1)
      t.lift('finger', 6, 1)
      expect(t.heard).toStrictEqual(['held menu sign'])
      expect(t.panned()).toBe(true)
    })

    await it('changes no tile when it only held, and drops the frame', async () => {
      const t = await openMap('eraser')
      t.hold(1, 1)
      t.lift('finger', 1, 1)
      expect(t.heard).toStrictEqual(['tile 1'])
      expect(t.framed().graphics.isVisible).toBe(false)
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2'])
    })

    await it('gives the frame up for a second finger', async () => {
      const t = await openMap('select')
      t.hold(1, 1)
      t.press('finger', 5, 1, 1)
      expect(t.framed().graphics.isVisible).toBe(false)
      expect(t.heard).toStrictEqual([])
    })
  })

  await describe('a piece in the hand', async () => {
    await it('is carried by a drag and laid once, where the finger lifts', async () => {
      const t = await openMap('eyedropper')
      t.drag('mouse', [1, 1], [2, 1])
      t.press('finger', 3, 3)
      t.move('finger', 4, 3)
      t.move('finger', 5, 3)
      expect(t.ghost().graphics.isVisible).toBe(true)
      expect(t.tiles('grass').length).toBe(2)
      t.lift('finger', 5, 3)
      expect(t.ghost().graphics.isVisible).toBe(false)
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2', '5,3:1', '6,3:2'])
      expect(t.panned()).toBe(false)
    })

    await it('shows the whole of it, also over the edge of the map, and only once drawn', async () => {
      const t = await openMap('eyedropper')
      t.drag('mouse', [1, 1], [2, 1])
      const shown = () => t.ghost().graphics.current as GraphicsGroup
      t.move('mouse', 3, 2)
      const inside = shown()
      // Grass and wall over each other are one picture: the wall hides the grass.
      expect(inside.members.length).toBe(2)
      t.move('mouse', 7, 3)
      expect(t.ghost().graphics.isVisible).toBe(true)
      expect(shown()).toBe(inside)
      expect([t.ghost().pos.x, t.ghost().pos.y]).toStrictEqual([7 * 16, 3 * 16])
      t.press('mouse', 7, 3)
      t.lift('mouse', 7, 3)
      expect(t.tiles('grass')).toStrictEqual(['1,1:1', '2,1:2', '7,3:1'])
    })

    await it('shows a block of the sheet whole over the edge too', async () => {
      const t = await openMap('pencil')
      t.session.activeStamp = { columns: 2, rows: 2, spriteIds: [1, 2, 3, 4] }
      t.move('mouse', 7, 3)
      expect((t.ghost().graphics.current as GraphicsGroup).members.length).toBe(4)
    })

    await it('is not laid when a second finger comes', async () => {
      const t = await openMap('eyedropper')
      t.drag('mouse', [1, 1], [2, 1])
      t.press('finger', 3, 3)
      t.move('finger', 5, 3)
      t.press('finger', 1, 3, 1)
      expect(t.tiles('grass').length).toBe(2)
    })
  })

  await describe('the eraser over a thing', async () => {
    const stand = { id: 'tree', layerId: 'grass', tileX: 2, tileY: 1, defId: 'sign' }
    const withTree = (map: MapData) => void map.objectPlacements?.push(stand)

    await it('takes the tiles and says once a stroke that the thing stays', async () => {
      const t = await openMap('eraser', withTree)
      t.drag('mouse', [1, 1], [5, 1])
      expect(t.tiles('grass')).toStrictEqual([])
      expect(t.things()).toStrictEqual(['sign 4,1', 'tree 2,1'])
      expect(t.heard).toStrictEqual(['tree stays'])
    })

    await it('says it of a tap too, also where no tile is, and nothing beside a thing', async () => {
      const t = await openMap('eraser')
      t.drag('mouse', [4, 1], [4, 1])
      expect(t.heard).toStrictEqual(['sign stays'])
      t.drag('mouse', [1, 1], [2, 1])
      expect(t.heard).toStrictEqual(['sign stays'])
    })

    await it('is the only one that says it', async () => {
      const t = await openMap('pencil', withTree)
      t.drag('mouse', [1, 1], [5, 1])
      expect(t.heard).toStrictEqual([])
    })

    await it('says nothing of a thing nobody can delete now', async () => {
      const t = await openMap('eraser', (map) => {
        map.layers.push({ id: 'shut', name: 'Shut', visible: true, locked: true, plane: 'hero', sprites: [] })
        for (const thing of map.objectPlacements ?? []) thing.layerId = 'shut'
      })
      t.drag('mouse', [4, 1], [5, 1])
      expect(t.heard).toStrictEqual([])
    })
  })

  // Eight by four tiles, so the handles are beside 3.5, 1.5 and so on, less than a tile outside.
  await describe('the edge of the map', async () => {
    await it('makes it bigger or smaller by the tiles it is dragged, with a finger too', async () => {
      if (!DOM_AVAILABLE) return
      const t = await openMap('select')
      t.drag('mouse', [8, 1.5], [11, 1.5])
      t.drag('finger', [-1, 1.5], [2, 1.5])
      t.drag('finger', [3.5, -1], [3.5, -3])
      t.drag('mouse', [3.5, 4], [3.5, 2.8])
      expect(t.heard).toStrictEqual(['right 3', 'left -3', 'top 2', 'bottom -1'])
      expect([t.panned(), t.sent()]).toStrictEqual([false, 0])
    })

    await it('shows how big it gets, and at least one tile stays', async () => {
      const t = await openMap('select')
      t.press('mouse', -1, 1.5)
      t.move('mouse', -3, 1.5)
      const { graphics, pos } = t.framed()
      const seen = () => [graphics.isVisible, pos.x / 16, graphics.current.width / 16, graphics.current.height / 16]
      expect(seen()).toStrictEqual([true, -2, 10, 4])
      t.move('mouse', 40, 1.5)
      expect(t.framed().graphics.current.width).toBe(16)
      t.lift('mouse', 40, 1.5)
      expect(t.heard).toStrictEqual(['left -7'])
      expect(graphics.isVisible).toBe(false)
    })

    await it('stays when it is put back, and when a second finger comes', async () => {
      const t = await openMap('select')
      t.press('finger', 8, 1.5)
      t.move('finger', 11, 1.5)
      t.move('finger', 8, 1.5)
      t.lift('finger', 8, 1.5)
      t.press('finger', 8, 1.5)
      t.move('finger', 11, 1.5)
      t.press('finger', 1, 1, 1)
      expect(t.heard).toStrictEqual([])
    })

    await it('can be dragged with every tool, and a stroke begins right at the edge all the same', async () => {
      for (const tool of ['pencil', 'fill', 'eraser', 'eyedropper', 'object'] as const) {
        const t = await openMap(tool)
        t.drag('mouse', [8, 1.5], [11, 1.5])
        t.drag('finger', [8, 1.5], [9, 1.5])
        expect([tool, t.heard, t.panned()]).toStrictEqual([tool, ['right 3', 'right 1'], false])
      }
      const pencil = await openMap('pencil')
      pencil.press('mouse', 7, 1.5)
      expect(pencil.grip()).toBe('none')
      pencil.lift('mouse', 7, 1.5)
      expect(pencil.heard).toStrictEqual([])
    })

    await it('has a hand for the mouse where it can be taken', async () => {
      const t = await openMap('select')
      t.move('mouse', 8, 1.5)
      const on = t.grip()
      t.move('mouse', 8, 3.5)
      expect([on, t.grip()]).toStrictEqual(['open', 'none'])
    })
  })
}
