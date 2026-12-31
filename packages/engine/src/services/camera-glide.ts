import { type Camera, Vector } from 'excalibur'
import type { Point2 } from './tile-geometry.ts'

const GLIDE_MS = 200

/**
 * A short way of the camera that gives way to everybody: whoever moves or zooms
 * it meanwhile ends it. `Camera.move` would win over them until it is there.
 */
export class CameraGlide {
  private readonly from: Point2
  private last: Point2 & { readonly zoom: number }
  private elapsed = 0

  constructor(
    camera: Pick<Camera, 'pos' | 'zoom'>,
    private readonly to: Point2,
    private readonly waits: () => boolean = () => false,
  ) {
    this.from = { x: camera.pos.x, y: camera.pos.y }
    this.last = { ...this.from, zoom: camera.zoom }
  }

  /** One frame further; `false` when there is nothing left to do. */
  goOn(camera: Pick<Camera, 'pos' | 'zoom'>, elapsedMs: number): boolean {
    const { from, to, last } = this
    if (camera.pos.x !== last.x || camera.pos.y !== last.y || camera.zoom !== last.zoom) return false
    if (this.elapsed === 0 && this.waits()) return true
    this.elapsed += elapsedMs
    const left = Math.max(0, 1 - this.elapsed / GLIDE_MS) ** 3
    camera.pos = new Vector(to.x + (from.x - to.x) * left, to.y + (from.y - to.y) * left)
    this.last = { x: camera.pos.x, y: camera.pos.y, zoom: last.zoom }
    return left > 0
  }
}
