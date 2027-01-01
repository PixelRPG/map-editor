import type Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Graphene from '@girs/graphene-1.0'
import type Gsk from '@girs/gsk-4.0'
import type Gtk from '@girs/gtk-4.0'

import { stepsClock } from '../../sprite/moving/clock.ts'
import type { PictureInSteps } from '../../sprite/moving/picture-in-steps.ts'
import { Sight } from '../../sprite/moving/sight.ts'
import { type OnTheClock, WORK_MS } from '../../sprite/moving/steps-clock.ts'
import type { GdkSprite } from '../../sprite/objects/GdkSprite.ts'
import type { InnerRect } from '../../utils/scroll-into-view.ts'
import { pixelsOf, textureOf } from '../cast/drawing-picture.ts'

interface MovingTile {
  readonly sprite: GdkSprite
  readonly index: number
  steps: PictureInSteps | null
  /** What it shows now, `null` for the picture that stands still. */
  now: Gdk.Texture | null
}

/** The tiles of a sheet that move, drawn in place of the same tiles of the picture that stands still. */
export class MovingTiles implements OnTheClock {
  private readonly tiles: readonly MovingTile[]
  private readonly sight: Sight
  /** The sheet without the tiles that move: a step can be clear where the picture is not. */
  private others: Gdk.Texture | null = null
  private isGoing = false

  constructor(
    private readonly widget: Gtk.Widget,
    private readonly texture: Gdk.Texture,
    sprites: readonly GdkSprite[],
    private readonly rectOf: (index: number) => InnerRect | null,
  ) {
    this.sight = new Sight(widget, () => stepsClock.look())
    this.tiles = sprites.flatMap((sprite, index) => (sprite.moves ? [{ sprite, index, steps: null, now: null }] : []))
  }

  begin(): void {
    if (this.tiles.length === 0) return
    this.sight.open()
    stepsClock.add(this)
  }

  end(): void {
    this.sight.close()
    stepsClock.remove(this)
    this.rest()
  }

  isSeen(): boolean {
    return this.tilesInSight().length > 0
  }

  show(ms: number): number {
    // A water has fifty pictures: a few at a time, so that the page opens as fast as ever.
    const workUntil = now() + WORK_MS
    let next = Number.POSITIVE_INFINITY
    let hasChanged = false
    for (const tile of this.tilesInSight()) {
      if (!tile.sprite.isWorkedOut && now() > workUntil) {
        next = 0
        continue
      }
      tile.steps ??= tile.sprite.moves?.() ?? null
      if (!tile.steps) continue
      const picture = tile.steps.at(ms)
      hasChanged ||= picture !== tile.now
      tile.now = picture
      next = Math.min(next, tile.steps.untilNext(ms))
    }
    if (hasChanged) this.draw(true)
    return next
  }

  rest(): void {
    if (this.isGoing) this.draw(false)
  }

  /** Draws the sheet at `dest` with its tiles as they are now. Answers whether it did: not while all stand still. */
  snapshot(snapshot: Gtk.Snapshot, dest: Graphene.Rect, filter: Gsk.ScalingFilter): boolean {
    if (!this.isGoing) return false
    this.others ??= this.withoutTiles()
    snapshot.append_scaled_texture(this.others, filter, dest)
    for (const { index, now } of this.tiles) {
      const at = this.rectOf(index)
      if (!at) continue
      const rect = new Graphene.Rect()
      rect.init(at.x, at.y, at.width, at.height)
      if (now) {
        snapshot.append_scaled_texture(now, filter, rect)
        continue
      }
      snapshot.push_clip(rect)
      snapshot.append_scaled_texture(this.texture, filter, dest)
      snapshot.pop()
    }
    return true
  }

  private draw(isGoing: boolean): void {
    this.isGoing = isGoing
    this.widget.queue_draw()
  }

  private tilesInSight(): MovingTile[] {
    const seen = this.sight.rect()
    if (!seen) return []
    return this.tiles.filter(({ index }) => {
      const at = this.rectOf(index)
      return at !== null && touch(at, seen)
    })
  }

  private withoutTiles(): Gdk.Texture {
    const sheet = pixelsOf(this.texture)
    const { width, stride = width * 4 } = sheet
    const data = Uint8Array.from(sheet.data)
    for (const { sprite } of this.tiles) {
      const { x, y, width: across, height } = sprite
      for (let row = y; row < y + height; row++) data.fill(0, row * stride + x * 4, row * stride + (x + across) * 4)
    }
    return textureOf({ ...sheet, data })
  }
}

const now = () => GLib.get_monotonic_time() / 1000

const touch = (one: InnerRect, other: InnerRect): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height
