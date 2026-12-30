import type { Actor } from 'excalibur'
import { MapCursorComponent } from '../components/map-cursor.component.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { nearestInBounds, type PixelRect } from '../services/map-bounds.ts'
import type { TilePoint } from '../services/map-piece.ts'
import { createMapCursorActor, refreshMapCursor } from '../services/piece-frame.ts'
import { worldToTile } from '../services/tile-geometry.ts'
import type { MapCursorKey } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/** What `TileEditorSystem` does for the keys, tile by tile as for a pointer. */
export interface CursorHands {
  /** Whether the tools are live. */
  isLive(): boolean
  /** Show what Enter would do there. */
  hover(at: TilePoint | null): void
  /** A tap. */
  tap(at: TilePoint): void
  /** A right click. */
  menu(at: TilePoint): void
  /** The button goes down there, moves on and is let go. */
  begin(at: TilePoint): void
  reach(at: TilePoint): void
  finish(): void
}

/**
 * The tile cursor of the keyboard. The arrows move it, Enter is a tap, and
 * Shift held with the arrows is a mouse button held down. It goes by tiles and
 * not by places on the screen, so what is behind the chrome is reached too.
 */
export class KeyCursor {
  private scene: MapScene | null = null
  private actor: Actor | null = null
  private isHeld = false

  constructor(private readonly hands: CursorHands) {}

  attach(scene: MapScene): void {
    this.scene = scene
    this.actor = createMapCursorActor()
    scene.add(this.actor)
  }

  detach(): void {
    this.isHeld = false
    this.scene = null
    this.actor?.kill()
    this.actor = null
  }

  /** The tile it is on, `null` while nobody uses the keys. */
  get at(): TilePoint | null {
    const cursor = this.cursor
    return cursor?.shown ? { x: cursor.x, y: cursor.y } : null
  }

  onKey(key: MapCursorKey): void {
    if (key.kind === 'hide') this.hide()
    else if (key.kind === 'let-go') this.letGo()
    else if (!this.hands.isLive()) return
    else if (key.kind === 'press') this.press(key.view)
    else if (key.kind === 'menu') this.menu(key.view)
    else if (key.kind === 'step') this.step(key)
    else this.step({ dx: 0, dy: 0, held: this.isHeld, view: key.view })
  }

  /** Draw it and what Enter would do again: the tool or the map is another one. */
  refresh(): void {
    if (this.at) this.hands.hover(this.at)
    this.draw()
  }

  /** A pointer took over, or the keys went elsewhere. */
  hide(): void {
    this.letGo()
    const cursor = this.cursor
    if (!cursor?.shown) return
    this.put(cursor, false)
    this.hands.hover(null)
  }

  private get cursor(): MapCursorComponent | null {
    return this.scene && SessionState.get(this.scene, MapCursorComponent)
  }

  private step({ dx, dy, held, view }: { dx: number; dy: number; held: boolean; view: PixelRect }): void {
    if (!held) this.letGo()
    const from = this.from(view)
    if (!from) return
    if (held && !this.isHeld) {
      this.isHeld = true
      this.hands.begin(from)
    }
    const to = this.onMap({ x: from.x + dx, y: from.y + dy })
    this.put(to, true)
    if (this.isHeld) this.hands.reach(to)
    else this.hands.hover(to)
  }

  private press(view: PixelRect): void {
    const at = this.from(view)
    if (!at) return
    this.put(at, true)
    // What Shift had begun ends here, as with the button let go.
    if (this.isHeld) this.letGo()
    else this.hands.tap(at)
    this.refresh()
  }

  private menu(view: PixelRect): void {
    const at = this.from(view)
    if (!at) return
    this.letGo()
    this.put(at, true)
    this.hands.menu(at)
  }

  private letGo(): void {
    if (!this.isHeld) return
    this.isHeld = false
    this.hands.finish()
    this.refresh()
  }

  /** Where the next key goes on from: where it was as long as one sees that, else the middle of what one sees. */
  private from(view: PixelRect): TilePoint | null {
    const map = this.scene?.mapResource?.mapData
    if (!map) return null
    const { cursor } = this
    const { tileWidth, tileHeight } = map
    if (cursor) {
      const x = (cursor.x + 0.5) * tileWidth
      const y = (cursor.y + 0.5) * tileHeight
      const isSeen = x >= view.left && y >= view.top && x < view.left + view.width && y < view.top + view.height
      if (cursor.shown || isSeen) return this.onMap(cursor)
    }
    return this.onMap(worldToTile(view.left + view.width / 2, view.top + view.height / 2, tileWidth, tileHeight))
  }

  private onMap({ x, y }: TilePoint): TilePoint {
    const map = this.scene?.mapResource?.mapData
    return map ? nearestInBounds(map, x, y) : { x, y }
  }

  private put({ x, y }: TilePoint, shown: boolean): void {
    if (this.scene) SessionState.set(this.scene, new MapCursorComponent(x, y, shown))
    this.draw()
  }

  private draw(): void {
    if (this.actor && this.scene) refreshMapCursor(this.actor, this.scene, this.at)
  }
}
