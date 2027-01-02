/**
 * A map worked on by hand in a spec: from the pointer and the keys to the map,
 * with the systems a map really has, and what the maker does with what it hears.
 */

import {
  type Actor,
  type Entity,
  EventEmitter,
  Graphic,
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
import type { MapData, SpriteSetData } from '../types/data/index.ts'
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
export const DOM_AVAILABLE = typeof document !== 'undefined'

export type Hand = 'mouse' | 'middle' | 'right' | 'finger'

/** Eight by four tiles: `ab` on the grass at 1,1 with `c` at hero height over `a`, and a sign at 4,1. */
export async function openMap(tool: EditorTool, change: (map: MapData, sheet: SpriteSetData) => void = () => {}) {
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
  const sheet = { id: 'tiles', columns: 10, sprites: Array.from({ length: 10 }, (_, id) => ({ id })) }
  change(mapData, sheet as unknown as SpriteSetData)
  const spriteSet = {
    data: sheet,
    sprites: sheet.sprites.map(() => new Picture({ width: 16, height: 16 })),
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
  const camera = { zoom: 1, x: 0, y: 0, updateTransform: () => {} }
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
        resolution: { width: mapData.columns * 16, height: mapData.rows * 16 },
        pixelRatio: 1,
        contentAreaOffset: { x: 0, y: 0 },
        screenToWorldCoordinates: (point: Vector) => point,
        worldToScreenCoordinates: (point: Vector) => point,
        getWorldBounds: () => null,
      },
    },
    camera,
    events: new EventEmitter(),
    physics: { config: {} },
    entityLibrary: [
      ...['sign', 'chest'].map((id) => ({ id, name: id, components: [] })),
      { id: 'door', name: 'door', components: [{ type: 'visual', spriteSetId: 'tiles', spriteId: 5 }] },
    ],
    mapResource,
    add: (entity: Entity) => void entities.push(entity),
    world: {
      entities,
      entityManager: { entities },
      remove: (entity: Entity) => void entities.splice(entities.indexOf(entity), 1),
      clearSystems: () => {},
    },
  })
  mapResource.addToScene(scene)

  const events = new EventEmitter<EngineEventMap>()
  Object.assign(scene, { mapEvents: events })
  const session = new EditorSession(() => scene, events)
  const history = new CommandHistory(() => scene, events, {
    currentMapId: () => mapData.id,
    closedMap: () => null,
  })
  SessionState.set(scene, new EditorModeComponent())
  const editing = new TileEditorSystem(events)
  for (const system of [new PointerGestureSystem(events), editing, new CameraControlSystem(events, mapResource)]) {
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
    assistant: { isPaused: () => false },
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
    scene,
    editing,
    events,
    session,
    history,
    key,
    cursor,
    /** A run begins and takes the tools away, or it is over and its last frame is drawn. */
    run: (isOn: boolean) => {
      if (isOn) return SessionState.unset(scene, EditorModeComponent)
      SessionState.set(scene, new EditorModeComponent())
      scene.events.emit('postupdate', {} as never)
    },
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
    zones: () =>
      (mapData.zones ?? [])
        .flatMap(({ id, cells }) => cells.map(([row, first, last]) => `${id} ${first},${row} to ${last},${row}`))
        .join(),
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
    tileBorder: () => entities.find(({ name }) => name === 'select-hover-border') as Actor,
    ghost: () => entities.find(({ name }) => name === 'tile-paint-preview') as Actor,
    tiles: (layerId: string) => {
      mapResource.syncShadowToMapData()
      const { sprites = [] } = mapData.layers.find(({ id }) => id === layerId) ?? {}
      return sprites.map(({ x, y, spriteId }) => `${x},${y}:${spriteId}`)
    },
  }
}
