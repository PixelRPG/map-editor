/** The widget half of `view-at-edge.gl.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import { until } from '@pixelrpg/engine/until'
import type { Engine } from '@pixelrpg/gjs'
import { type Actor, PointerButton, PointerType, vec } from 'excalibur'

import { openGame } from './every-page.probe.ts'

export { hasGl } from './stop-keeps-the-place.probe.ts'

interface Parts {
  readonly _engineCtl: { readonly engine: Engine | null }
  readonly _scene_editor_view: { readonly _mapData: { readonly id: string } | null }
}

type Place = readonly [x: number, y: number]

/** What came of a finger that holds the inn still at the lower edge. */
export interface EdgeReport {
  /** How many px of the screen the view went down. */
  readonly went: number
  /** From the finger to the house, in px of the screen: as it was taken, and at the end of the way. */
  readonly offsets: readonly [Place, Place]
  /** The view once the finger is gone, and some frames later. */
  readonly after: readonly [number, number]
  /** The tile of its door: before, once it was let go, and after one Undo. */
  readonly doors: readonly Place[]
}

const TILE = 16
const ZOOM = 2

/** Mark the inn on the village square, pull it over the bars at the lower edge and hold still there. */
export async function holdAtTheLowerEdge(size: {
  readonly width: number
  readonly height: number
}): Promise<EdgeReport> {
  const { parts: all, act, close } = await openGame(size)
  const parts = all as unknown as Parts
  const engine = () => parts._engineCtl.engine as Engine
  act('open-scene-by-id', 'village')
  await until(() => engine()?.currentMapId === 'village' && parts._scene_editor_view._mapData?.id === 'village')
  act('set-tool', 'select')
  const excalibur = engine().excalibur?.excalibur
  if (!excalibur) throw new Error('no engine')
  const frames = async (count: number) => {
    let seen = 0
    const sub = excalibur.on('postframe', () => void seen++)
    await until(() => seen >= count)
    sub.close()
  }
  const { screen, currentScene: scene } = excalibur
  const { pointers } = excalibur.input
  const door = (): Place => {
    const all = (scene as unknown as { mapResource: { mapData: { objectPlacements: ObjectAt[] } } }).mapResource
    const at = all.mapData.objectPlacements.find(({ id }) => id === 'p-inn-door')
    return at ? [at.tileX, at.tileY] : [-1, -1]
  }
  const finger = (kind: 'down' | 'move' | 'up', [x, y]: Place) => {
    if (kind !== 'move') pointers.currentFramePointerDown.set(1, kind === 'down')
    const event = { pointerId: 1, screenPos: vec(x, y), pointerType: PointerType.Touch, button: PointerButton.Left }
    pointers.emit(kind, event as never)
  }
  const top = () => Math.round(scene.camera.y * ZOOM)
  const seen = (x: number, y: number): Place => {
    const { x: left, y: above } = screen.worldToScreenCoordinates(vec(x, y))
    return [Math.round(left), Math.round(above)]
  }
  const offset = ([x, y]: Place): Place => {
    const { pos, graphics } = scene.world.entities.find(({ name }) => name === 'piece-frame') as Actor
    if (!graphics.isVisible) throw new Error('no house is marked')
    const [left, above] = seen(pos.x, pos.y)
    return [left - x, above - y]
  }

  const doors = [door()]
  // The wall beside the door: by its lowest row a house can be held as far down as the map goes.
  const [column, row] = [doors[0][0] - 1, doors[0][1]]
  engine().setCameraView({ x: column * TILE, y: row * TILE - 24, zoom: ZOOM })
  await frames(3)
  const start = seen(column * TILE + TILE / 2, row * TILE + TILE / 2)
  finger('down', start)
  finger('up', start)
  await frames(3)
  const taken = offset(start)
  const from = top()
  const edge: Place = [start[0], screen.resolution.height - 20]
  finger('down', start)
  finger('move', [start[0], start[1] + 60])
  await frames(2)
  finger('move', edge)
  // It lies still from here on, longer than a picture without a change is drawn.
  await until(() => top() - from > 200)
  const offsets = [taken, offset(edge)] as const
  finger('up', edge)
  const letGo = top()
  await frames(5)
  const after = [letGo, top()] as const
  doors.push(door())
  engine().undo()
  doors.push(door())
  const went = after[0] - from
  close()
  return { went, offsets, after, doors }
}

interface ObjectAt {
  readonly id: string
  readonly tileX: number
  readonly tileY: number
}
