import { Actor, Color, GraphicsGroup, Vector, vec } from 'excalibur'
import { zFor } from '../components/index.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import type { MapData, ZoneRun } from '../types/data/index.ts'
import { EDITOR_CONSTANTS } from '../utils/constants.ts'
import { zoneColour } from '../utils/zone-colour.ts'
import { cameraView } from './fill-preview.ts'
import type { GridCell } from './flood-fill.ts'
import { RegionGraphic } from './region-graphic.ts'
import { type ZoneStroke, zoneGridCells } from './zone-stroke.ts'

/** Outline of the armed zone and of the stroke, in screen pixels. */
const OUTLINE_WIDTH = 3
/** The other zones have no outline and more tint: forty ragged outlines cost most of a millisecond a frame. */
const PLAIN_TINT_ALPHA = 0.35

interface DrawnZone {
  readonly cells: readonly ZoneRun[]
  readonly colour: string
  readonly armed: boolean
  readonly graphic: RegionGraphic
}

/**
 * Draws the zones of a map, and over them the stroke that is being drawn.
 *
 * A region is worked out once and then only drawn. {@link show} builds a new
 * one just for the zones that look different from before, and compares the
 * cells themselves for that, because a `zone.paint` writes a new list to
 * every zone. A running stroke has its own region, so a drag builds no zone.
 */
export class ZoneOverlay {
  /** Above every tile plane and below the hover ghosts, like the wall hatching. */
  readonly zones = overlayActor('zone-overlay', 40)
  readonly stroke = overlayActor('zone-stroke', 41)
  private drawn = new Map<string, DrawnZone>()

  constructor(private readonly scene: MapScene) {
    scene.add(this.zones)
    scene.add(this.stroke)
  }

  show(map: MapData, armedId: string | null): void {
    const origin = this.mapOrigin()
    const before = this.drawn
    this.drawn = new Map()
    for (const [index, zone] of (map.zones ?? []).entries()) {
      if (zone.cells.length === 0) continue
      const look = { cells: zone.cells, colour: zoneColour(index), armed: zone.id === armedId }
      const old = before.get(zone.id)
      const graphic =
        old && sameLook(old, look) ? old.graphic : this.region(map, zoneGridCells(zone.cells), look.colour, look.armed)
      this.drawn.set(zone.id, { ...look, graphic })
    }
    const regions = [...this.drawn.values()].map(({ graphic }) => graphic)
    const changed = before.size !== regions.length || [...before.values()].some((old, i) => old.graphic !== regions[i])
    if (changed) {
      this.zones.graphics.use(
        new GraphicsGroup({
          useAnchor: false,
          members: regions.map((graphic) => ({ graphic, offset: graphic.worldOrigin.sub(origin) })),
        }),
      )
    }
    this.zones.pos = origin
    this.zones.graphics.isVisible = regions.length > 0
  }

  /** Draw `stroke` in the colour of its zone, or in red when it erases. `null` ends it. */
  showStroke(map: MapData, stroke: ZoneStroke | null): void {
    this.stroke.graphics.isVisible = !!stroke && stroke.cells.length > 0
    if (!stroke || stroke.cells.length === 0) return
    const colour =
      stroke.zoneId === null
        ? EDITOR_CONSTANTS.ERASE_PREVIEW_COLOR
        : zoneColour(map.zones?.findIndex(({ id }) => id === stroke.zoneId) ?? 0)
    const region = this.region(map, [...stroke.cells], colour, true)
    this.stroke.graphics.use(region)
    this.stroke.pos = region.worldOrigin
  }

  hide(): void {
    this.zones.graphics.isVisible = false
    this.stroke.graphics.isVisible = false
  }

  private region(map: MapData, cells: GridCell[], colour: string, armed: boolean): RegionGraphic {
    const tintColor = Color.fromHex(colour)
    tintColor.a = armed ? EDITOR_CONSTANTS.FILL_PREVIEW_TINT_ALPHA : PLAIN_TINT_ALPHA
    const graphic = new RegionGraphic({
      cells,
      tileWidth: map.tileWidth,
      tileHeight: map.tileHeight,
      tintColor,
      strokeColor: armed ? Color.fromHex(colour) : null,
      lineWidth: OUTLINE_WIDTH,
      view: () => cameraView(this.scene),
    })
    const { x, y } = graphic.cellBounds
    graphic.worldOrigin = this.mapOrigin().add(vec(x * map.tileWidth, y * map.tileHeight))
    return graphic
  }

  /** Where the map's first cell is in the world: the same on every plane. */
  private mapOrigin(): Vector {
    for (const { pos } of this.scene.mapResource.tileMaps()) return pos
    return Vector.Zero
  }
}

function overlayActor(name: string, z: number): Actor {
  const actor = new Actor({ name, anchor: vec(0, 0) })
  actor.z = zFor('overlay') + z
  actor.graphics.anchor = vec(0, 0)
  actor.graphics.isVisible = false
  return actor
}

function sameLook(a: Omit<DrawnZone, 'graphic'>, b: Omit<DrawnZone, 'graphic'>): boolean {
  return a.colour === b.colour && a.armed === b.armed && sameCells(a.cells, b.cells)
}

function sameCells(a: readonly ZoneRun[], b: readonly ZoneRun[]): boolean {
  return a === b || (a.length === b.length && a.every((run, i) => run.every((value, k) => value === b[i][k])))
}
