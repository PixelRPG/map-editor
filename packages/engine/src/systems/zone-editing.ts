import type { EventEmitter } from 'excalibur'
import type { Command } from '../commands/index.ts'
import { ActiveZoneComponent, EditorModeComponent, type EditorTool } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { GridCell } from '../services/flood-fill.ts'
import { zoneAt } from '../services/zone-cells.ts'
import { ZoneOverlay } from '../services/zone-overlay.ts'
import { buildZonePaintCommand, ZoneStroke, zoneFillCells } from '../services/zone-stroke.ts'
import type { MapData } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { SubscriptionScope } from '../utils/subscription-scope.ts'

/**
 * What the tools do while zones are edited ({@link ActiveZoneComponent}), and
 * the overlay that shows the zones meanwhile.
 *
 * Owned by `TileEditorSystem`, which finds the cell under the pointer and asks
 * {@link active} before it looks at a layer: a zone is on none, so a locked
 * layer does not stop it.
 */
export class ZoneEditing {
  private readonly subscriptions = new SubscriptionScope()
  private scene: MapScene | null = null
  private overlay: ZoneOverlay | null = null
  private stroke: ZoneStroke | null = null

  constructor(private readonly dispatch: (command: Command) => void) {}

  attach(scene: MapScene, events: EventEmitter<EngineEventMap>): void {
    this.scene = scene
    // A test run takes the editor mode away and gives it back: the zones go
    // and return with it, and the zone stays armed.
    this.subscriptions.add(
      SessionState.subscribe(scene, ActiveZoneComponent, () => this.onSessionChanged()),
      SessionState.subscribe(scene, EditorModeComponent, () => this.onSessionChanged()),
    )
    // An edit here, an undo, a peer and the assistant all come this way.
    const onMapChanged = () => this.onMapChanged()
    this.subscriptions.add(
      events.on(EngineEvent.COMMAND_EXECUTED, onMapChanged),
      events.on(EngineEvent.COMMAND_REVERTED, onMapChanged),
      events.on(EngineEvent.REMOTE_COMMAND_APPLIED, onMapChanged),
    )
  }

  detach(): void {
    this.subscriptions.closeAll()
    this.stroke = null
    this.overlay = null
    this.scene = null
  }

  /** Whether the tools work on zones now. */
  get active(): boolean {
    return this.armed !== null
  }

  /** Whether a drag with `tool` has something to draw with. Erase needs no zone. */
  canStroke(tool: EditorTool): boolean {
    return tool === 'eraser' || (tool === 'pencil' && !!this.armed?.zoneId)
  }

  tap(tool: EditorTool, cell: GridCell): void {
    const map = this.map
    const zoneId = this.armed?.zoneId ?? null
    if (!map) return
    if (tool === 'eyedropper') this.pick(cell)
    else if (tool === 'eraser') this.paint(null, [cell])
    else if (zoneId === null) return
    else if (tool === 'pencil') this.paint(zoneId, [cell])
    else if (tool === 'fill') this.paint(zoneId, zoneFillCells(map, cell))
  }

  /** Arm the zone at `cell`. Where there is none, the armed one stays. */
  pick(cell: GridCell): void {
    const zone = this.map && zoneAt(this.map, cell.x, cell.y)
    if (this.scene && zone) SessionState.set(this.scene, new ActiveZoneComponent(zone.id))
  }

  openStroke(tool: EditorTool): void {
    this.stroke = new ZoneStroke(tool === 'eraser' ? null : (this.armed?.zoneId ?? null))
  }

  /** The drag crossed `cells`. Does nothing after the stroke was dropped. */
  extendStroke(cells: readonly GridCell[]): void {
    const stroke = this.stroke
    if (!stroke) return
    const claimed = cells.filter((cell) => stroke.claim(cell))
    if (claimed.length > 0) this.drawStroke()
  }

  /** The finger lifted: one command, so one undo step and one operation for peers. */
  commitStroke(): void {
    const stroke = this.stroke
    this.abandonStroke()
    if (stroke) this.paint(stroke.zoneId, stroke.cells)
  }

  /** Forget the stroke. The map never knew of it. */
  abandonStroke(): void {
    if (!this.stroke) return
    this.stroke = null
    this.drawStroke()
  }

  private paint(zoneId: string | null, cells: readonly GridCell[]): void {
    const command = this.map && buildZonePaintCommand(this.map, zoneId, cells)
    if (command) this.dispatch(command)
  }

  private get armed(): ActiveZoneComponent | null {
    return this.scene && SessionState.get(this.scene, ActiveZoneComponent)
  }

  private get map(): MapData | null {
    return this.scene?.mapResource?.mapData ?? null
  }

  private get visible(): boolean {
    return this.active && !!this.scene && SessionState.get(this.scene, EditorModeComponent) !== null
  }

  private onSessionChanged(): void {
    // A stroke paints the zone it began with or none at all.
    const zoneId = this.stroke?.zoneId ?? null
    if (!this.visible || (zoneId !== null && zoneId !== this.armed?.zoneId)) this.abandonStroke()
    this.refresh()
  }

  private onMapChanged(): void {
    const zoneId = this.armed?.zoneId ?? null
    const gone = zoneId !== null && !this.map?.zones?.some(({ id }) => id === zoneId)
    // Whoever deleted it: the page stays open with none chosen.
    if (gone && this.scene) SessionState.set(this.scene, new ActiveZoneComponent(null))
    else this.refresh()
  }

  private refresh(): void {
    const map = this.map
    if (!this.visible || !map || !this.scene) {
      this.overlay?.hide()
      return
    }
    this.overlay ??= new ZoneOverlay(this.scene)
    this.overlay.show(map, this.armed?.zoneId ?? null)
  }

  private drawStroke(): void {
    if (this.map) this.overlay?.showStroke(this.map, this.stroke)
  }
}
