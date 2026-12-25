/**
 * A piece of the map by hand: the frame of the mouse, the held finger, and
 * what still moves the view. From the pointer to the map, with the systems a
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
import { EditorModeComponent } from '../components/index.ts'
import { CommandHistory } from '../engine/command-history.ts'
import { EditorSession } from '../engine/editor-session.ts'
import { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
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

type Hand = 'mouse' | 'middle' | 'finger'

/** Eight by four tiles: `ab` on the grass at 1,1 with `c` at hero height over `a`, and a sign at 4,1. */
async function openMap(tool: EditorTool) {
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
  const entities: Entity[] = []
  const scene = Object.create(MapScene.prototype) as MapScene
  const camera = { zoom: 1, x: 0, y: 0 }
  Object.assign(scene, {
    engine: {
      currentScene: scene as Scene,
      input: { pointers: Object.assign(pointers, { primary: pointers }) },
      screen: {
        events: new EventEmitter(),
        resolution: { width: 128, height: 64 },
        pixelRatio: 1,
        contentAreaOffset: { x: 0, y: 0 },
        screenToWorldCoordinates: (point: Vector) => point,
        getWorldBounds: () => null,
      },
    },
    camera,
    physics: { config: {} },
    entityLibrary: [],
    mapResource,
    add: (entity: Entity) => void entities.push(entity),
    world: { entityManager: { entities }, clearSystems: () => {} },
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
  events.on(EngineEvent.PLACEMENT_CONTEXT_REQUESTED, ({ placementId }) => void heard.push(`menu ${placementId}`))
  events.on(EngineEvent.PIECE_TAKEN, ({ stamp, things, atLimit }) => {
    heard.push(stamp ? `${stamp.columns}x${stamp.rows}` : 'nothing', `${things} things`)
    if (atLimit) heard.push('at the limit')
    if (!stamp) return
    session.activeStamp = stamp
    session.activeTool = 'pencil'
  })

  const at = (x: number, y: number) => ({ x: x * 16 + 8, y: y * 16 + 8 })
  const event = (hand: Hand, x: number, y: number, pointerId = 0) => ({
    pointerId,
    screenPos: at(x, y),
    pointerType: hand === 'finger' ? PointerType.Touch : PointerType.Mouse,
    button: hand === 'middle' ? PointerButton.Middle : PointerButton.Left,
  })
  const press = (hand: Hand, x: number, y: number, pointerId = 0) => {
    down.set(pointerId, true)
    pointers.emit('down', event(hand, x, y, pointerId) as never)
  }
  const hold = (x: number, y: number) => {
    press('finger', x, y)
    events.emit(EngineEvent.POINTER_LONG_PRESS, { screenPos: at(x, y) })
  }
  const move = (hand: Hand, x: number, y: number) => pointers.emit('move', event(hand, x, y) as never)
  const lift = (hand: Hand, x: number, y: number) => {
    down.set(0, false)
    pointers.emit('up', event(hand, x, y) as never)
  }
  return {
    session,
    history,
    heard,
    press,
    hold,
    move,
    lift,
    drag: (hand: Hand, from: [number, number], to: [number, number]) => {
      press(hand, ...from)
      move(hand, ...to)
      lift(hand, ...to)
    },
    panned: () => camera.x !== 0 || camera.y !== 0,
    framed: () =>
      entities.find(({ name }) => name === 'piece-frame') as unknown as { graphics: { isVisible: boolean } },
    ghost: () => entities.find(({ name }) => name === 'tile-paint-preview') as Actor,
    tiles: (layerId: string) => {
      mapResource.syncShadowToMapData()
      const { sprites = [] } = mapData.layers.find(({ id }) => id === layerId) ?? {}
      return sprites.map(({ x, y, spriteId }) => `${x},${y}:${spriteId}`)
    },
  }
}

export default async () => {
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
      t.drag('mouse', [4, 0], [6, 3])
      expect(t.heard).toStrictEqual(['nothing', '1 things'])
      expect(t.session.activeTool).toBe('eyedropper')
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
      expect(t.heard).toStrictEqual(['menu sign'])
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
}
