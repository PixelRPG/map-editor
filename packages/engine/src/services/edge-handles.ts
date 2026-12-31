import { Actor, Color, type ExcaliburGraphicsContext, Graphic, vec } from 'excalibur'
import { ActiveToolComponent, DragIntentComponent, zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { SessionState } from '../utils/session-state.ts'
import { mapPixelRect, type SideChange } from './map-bounds.ts'
import { areToolsHere } from './runtime-mode.ts'

/** The four handles beside the map that make it bigger or smaller. Everything is in screen pixels, whatever the zoom. */

const LINE = Color.fromHex('#ffffff')
const RIM = Color.fromHex('#1a1a1a')
const LENGTH = 40
const THICKNESS = 6
/** From the edge of the map to the middle of the handle. */
const GAP = 12
/** How far around its middle a handle is taken: as big as a finger, and only a little of the map. */
const REACH = 22

export type MapSide = keyof SideChange

const SIDES: readonly MapSide[] = ['top', 'bottom', 'left', 'right']

/** Where the middle of each handle is in the world; `null` while nobody can take one. */
function handlesOf(scene: MapScene): Record<MapSide, { x: number; y: number }> | null {
  const map = scene.mapResource?.mapData
  if (!map || !areToolsHere(scene)) return null
  const { left, top, width, height } = mapPixelRect(map)
  const gap = GAP / scene.camera.zoom
  return {
    top: { x: left + width / 2, y: top - gap },
    bottom: { x: left + width / 2, y: top + height + gap },
    left: { x: left - gap, y: top + height / 2 },
    right: { x: left + width + gap, y: top + height / 2 },
  }
}

/**
 * The side whose handle is at a point of the world. A tool that draws keeps
 * every tile of the map: a stroke may begin right at the edge.
 */
export function handleAt(scene: MapScene, point: { x: number; y: number }): MapSide | null {
  const handles = handlesOf(scene)
  if (!handles) return null
  const draws = (SessionState.get(scene, ActiveToolComponent)?.tool ?? 'select') !== 'select'
  if (draws && isOnMap(scene, point)) return null
  const reach = REACH / scene.camera.zoom
  const isNear = ({ x, y }: { x: number; y: number }) => Math.max(Math.abs(point.x - x), Math.abs(point.y - y)) <= reach
  return SIDES.find((side) => isNear(handles[side])) ?? null
}

function isOnMap(scene: MapScene, { x, y }: { x: number; y: number }): boolean {
  const { left, top, width, height } = mapPixelRect(scene.mapResource.mapData)
  return x >= left && x < left + width && y >= top && y < top + height
}

/** Looks at the map each time it is drawn, so no change of size or mode has to be told. */
class EdgeHandles extends Graphic {
  constructor(private readonly scene: MapScene) {
    super({ width: 1, height: 1 })
  }

  protected _drawImage(ctx: ExcaliburGraphicsContext): void {
    const handles = handlesOf(this.scene)
    // The new size is written there while an edge moves.
    if (!handles || SessionState.get(this.scene, DragIntentComponent)?.intent === 'edge') return
    const px = 1 / this.scene.camera.zoom
    for (const side of SIDES) {
      const { x, y } = handles[side]
      const lies = side === 'top' || side === 'bottom'
      const width = (lies ? LENGTH : THICKNESS) * px
      const height = (lies ? THICKNESS : LENGTH) * px
      ctx.drawRectangle(vec(x - width / 2, y - height / 2), width, height, LINE, RIM, px)
    }
  }

  clone(): EdgeHandles {
    return new EdgeHandles(this.scene)
  }
}

export function createEdgeHandlesActor(scene: MapScene): Actor {
  const actor = new Actor({ name: 'edge-handles', anchor: vec(0, 0) })
  actor.z = zFor('overlay') + 60
  actor.graphics.anchor = vec(0, 0)
  // It draws around the whole map, not where the actor is.
  actor.graphics.forceOnScreen = true
  actor.graphics.use(new EdgeHandles(scene))
  return actor
}
