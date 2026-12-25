import { Actor, CollisionType, Color, type Scene, System, SystemType, vec, type World } from 'excalibur'
import type { MapResource } from '../resource/MapResource.ts'
import { BarsGraphic } from '../services/bars-graphic.ts'
import { mapPixelRect, type PixelRect } from '../services/map-bounds.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'

/** Below all tiles: whatever hangs over the edge covers it. */
const MAP_EDGE_Z = -100_000

/** Seen on a light and on a dark surrounding. */
const COLOUR = Color.fromHex('#8b8b90')

/** Thickness on the screen, px. */
const THICKNESS = 2

/**
 * A line around the map while it is edited. Without it an empty map looks like
 * nothing at all, and one cannot see where it ends.
 */
export class MapEdgeSystem extends System {
  public readonly systemType = SystemType.Update

  private scene: Scene | null = null
  private line: Actor | null = null
  /** What the line was made for. */
  private made = ''

  constructor(private readonly mapResource: MapResource) {
    super()
  }

  public onInitialize(world: World, scene: Scene): void {
    if (super.onInitialize) super.onInitialize(world, scene)
    this.scene = scene
  }

  public dispose(): void {
    this.clear()
    this.scene = null
  }

  public onUpdate(_elapsedMs: number): void {
    const scene = this.scene
    const map = this.mapResource.mapData
    if (!scene || !map || isRuntimeModeActive(scene)) {
      this.clear()
      return
    }
    const rect = mapPixelRect(map)
    const thickness = THICKNESS / (scene.camera.zoom || 1)
    const key = [rect.left, rect.top, rect.width, rect.height, thickness.toFixed(2)].join()
    if (this.made === key) return
    this.clear()
    this.made = key
    this.line = edgeLine(rect, thickness)
    scene.add(this.line)
  }

  private clear(): void {
    this.line?.kill()
    this.line = null
    this.made = ''
  }
}

/** The line lies outside of the map and hides none of it. */
function edgeLine({ left, top, width, height }: PixelRect, line: number): Actor {
  const surface = { width: width + 2 * line, height: height + 2 * line }
  const actor = new Actor({
    name: 'map-edge',
    pos: vec(left - line, top - line),
    anchor: vec(0, 0),
    z: MAP_EDGE_Z,
    collisionType: CollisionType.PreventCollision,
  })
  const bars = [
    { at: vec(0, 0), width: surface.width, height: line },
    { at: vec(0, line + height), width: surface.width, height: line },
    { at: vec(0, line), width: line, height },
    { at: vec(line + width, line), width: line, height },
  ]
  actor.graphics.use(new BarsGraphic(surface, bars, COLOUR))
  return actor
}
