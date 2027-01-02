import type { LayerPlane } from '@pixelrpg/engine'
import type { BrushMode, BrushPage, LayersPage, PickBeside, SelectedPage, SheetStampPick } from '@pixelrpg/gjs'

/**
 * Inspector → top-bar + engine wiring, one function per page.
 *
 * These connect once per view lifetime: the pages persist across scene
 * switches AND across the wide↔phone re-host (`EditorPages.host`), so
 * re-connecting in `vfunc_map` would double-fire.
 */

/** What the Brush page's picks drive. */
export interface BrushPageWiring {
  /** Switch to Paint unless the armed tool already paints a tile. */
  armPaintingTool(): void
  setActiveTile(tileId: number): void
  /**
   * Widen the tile just picked to the whole dragged block. Always
   * preceded by a {@link BrushPageWiring.setActiveTile} call for the
   * block's anchor, so this only has to arm the brush — the chip, the
   * recent strip and the tool switch already happened.
   */
  setActiveStamp(pick: SheetStampPick): void
  armObjectBrush(defId: string): void
  /** Re-point the sheet at another of the map's tilesets. */
  selectTileset(spriteSetId: string): void
  /** Re-point it at the one of this picture, and take that in the hand. */
  takeBeside(pick: PickBeside): void
  /** Add a starter pack to the project and this map, then paint with it. */
  addStarterPack(packId: string): void
  /** Take a ready-made house or cave into the hand. */
  takeReadyMade(id: string): void
  /** Another colour for a part of the building in the hand. */
  colourBuilding(part: string, colour: number): void
  /**
   * Arm a terrain brush of the loaded tileset — the empty string clears
   * it. The tool switch a non-painting tool needs lives in the action
   * behind this, so a D-Bus driver gets it too.
   */
  setActiveTerrain(terrainId: string): void
  selectPlane(plane: LayerPlane): void
  /** Tiles, Things or Zones: the last one starts zone editing, the others end it. */
  selectMode(mode: BrushMode): void
  chooseZone(zoneId: string): void
  createZone(): void
  openZoneSettings(zoneId: string): void
  /** The "choose a layer" row leads to the Layers page, wherever it is hosted. */
  openLayersPage(): void
  /**
   * Get the sheet out of the way once a Thing is armed: on a phone the
   * page fills the sheet, and the next gesture belongs to the canvas.
   * A no-op in the wide inspector, which never covers the map.
   */
  collapseSheet(): void
  /** All the room there is for a search on a phone. */
  fillWithSheet(): void
}

export function wireBrushPage(page: BrushPage, ctx: BrushPageWiring): void {
  page.connect('tile-selected', (_p: BrushPage, tileId: number) => {
    // Picking a tile means "paint this tile", the mirror of an object pick
    // arming the Object tool.
    ctx.armPaintingTool()
    ctx.setActiveTile(tileId)
  })
  // Second half of a dragged pick: the sheet emits this straight after
  // the anchor's `tile-selected`, so the brush ends up holding the block
  // the user actually framed.
  page.connect('stamp-selected', (_p: BrushPage, pick: SheetStampPick) => ctx.setActiveStamp(pick))
  // Picking what to place arms the brush AND the Object tool in one step,
  // just like picking a tile arms the pencil's active tile.
  page.connect('object-brush-selected', (_p: BrushPage, defId: string) => {
    ctx.armObjectBrush(defId)
    ctx.collapseSheet()
  })
  page.connect('tileset-selected', (_p: BrushPage, spriteSetId: string) => ctx.selectTileset(spriteSetId))
  page.connect('picked-beside', (_p: BrushPage, pick: PickBeside) => {
    ctx.armPaintingTool()
    ctx.takeBeside(pick)
  })
  page.connect('starter-pack-selected', (_p: BrushPage, packId: string) => ctx.addStarterPack(packId))
  page.connect('ready-made-selected', (_p: BrushPage, id: string) => {
    ctx.takeReadyMade(id)
    ctx.collapseSheet()
  })
  page.connect('building-colour-selected', (_p: BrushPage, part: string, colour: number) =>
    ctx.colourBuilding(part, colour),
  )
  // Same two steps as a Thing: the brush is armed and the sheet gets out
  // of the way, because the next gesture belongs to the canvas (§6.1).
  // A tile pick does NOT collapse — picking tiles is a browsing gesture,
  // and the sheet is what is being browsed.
  page.connect('terrain-selected', (_p: BrushPage, terrainId: string) => {
    ctx.setActiveTerrain(terrainId)
    ctx.collapseSheet()
  })
  page.connect('plane-selected', (_p: BrushPage, plane: string) => ctx.selectPlane(plane as LayerPlane))
  page.connect('find-opened', () => ctx.fillWithSheet())
  page.connect('layers-requested', () => ctx.openLayersPage())
  page.connect('mode-selected', (_p: BrushPage, mode: string) => ctx.selectMode(mode as BrushMode))
  page.connect('zone-selected', (_p: BrushPage, zoneId: string) => ctx.chooseZone(zoneId))
  page.connect('new-zone-requested', () => ctx.createZone())
  page.connect('zone-settings-requested', (_p: BrushPage, zoneId: string) => ctx.openZoneSettings(zoneId))
}

/** What the Layers page's toggles drive. */
export interface LayersPageWiring {
  setActiveLayer(layerId: string): void
  setLayerVisible(layerId: string, visible: boolean): void
  setLayerLocked(layerId: string, locked: boolean): void
  /**
   * A row was dropped in section `plane` at array position `index`.
   * The engine decides whether that is a reorder or a change of plane.
   */
  moveLayer(layerId: string, plane: LayerPlane, index: number): void
  /** Undoable rename — the new name is already non-empty and changed. */
  renameLayer(layerId: string, name: string): void
  /** Copy the layer with its tiles and placements, right above it. */
  duplicateLayer(layerId: string): void
  /** Drop the layer; offers an undo instead of asking first. */
  deleteLayer(layerId: string): void
}

/**
 * The flag toggles only dispatch + persist: the engine turns them into
 * undoable, collab-synced commands and echoes `LAYER_FLAG_CHANGED` back,
 * which is the single owner of the view's layer cache. Writing the cache
 * here too would be the parallel state AGENTS.md forbids.
 */
export function wireLayersPage(page: LayersPage, ctx: LayersPageWiring): void {
  page.connect('layer-selected', (_l: LayersPage, id: string) => ctx.setActiveLayer(id))
  page.connect('layer-visibility-toggled', (_l: LayersPage, layerId: string, visible: boolean) => {
    ctx.setLayerVisible(layerId, visible)
  })
  page.connect('layer-lock-toggled', (_l: LayersPage, layerId: string, locked: boolean) => {
    ctx.setLayerLocked(layerId, locked)
  })
  page.connect('layer-move-requested', (_l: LayersPage, layerId: string, plane: string, index: number) => {
    ctx.moveLayer(layerId, plane as LayerPlane, index)
  })
  page.connect('layer-rename-requested', (_l: LayersPage, layerId: string, name: string) =>
    ctx.renameLayer(layerId, name),
  )
  page.connect('layer-duplicate-requested', (_l: LayersPage, layerId: string) => ctx.duplicateLayer(layerId))
  page.connect('layer-delete-requested', (_l: LayersPage, layerId: string) => ctx.deleteLayer(layerId))
}

/** What the Selected page's actions drive. */
export interface SelectedPageWiring {
  openObjectDefinition(defId: string): void
  /** Dispatch the undoable RemoveObjectCommand and refresh the placement list. */
  removePlacement(placementId: string): void
  /** Lay a copy of the placement on a free neighbouring tile and select it. */
  duplicatePlacement(placementId: string): void
  /**
   * A committed edit of the placement's definition. `entityJson` is the
   * WHOLE definition as the user now sees it; the host diffs it against
   * the base to produce the per-instance overrides.
   */
  applyPlacementEdit(placementId: string, entityJson: string): void
  /**
   * The "Goes to" row was activated: ask which map this door leads to.
   * The row only exists for a door, so the host can take the placement
   * being one for granted.
   */
  requestDoorTarget(placementId: string): void
  /** "Draw its round": from now on a tap on the map is a stop. */
  drawRound(placementId: string): void
  /** Draw the way of an open walk on the map; `''` draws none. */
  previewWalk(placementId: string, walksJson: string): void
}

export function wireSelectedPage(page: SelectedPage, ctx: SelectedPageWiring): void {
  page.connect('object-open-requested', (_p: SelectedPage, defId: string) => ctx.openObjectDefinition(defId))
  page.connect('object-remove-requested', (_p: SelectedPage, placementId: string) => ctx.removePlacement(placementId))
  page.connect('object-duplicate-requested', (_p: SelectedPage, placementId: string) =>
    ctx.duplicatePlacement(placementId),
  )
  page.connect('overrides-changed', (_p: SelectedPage, placementId: string, entityJson: string) =>
    ctx.applyPlacementEdit(placementId, entityJson),
  )
  page.connect('door-target-requested', (_p: SelectedPage, placementId: string) => ctx.requestDoorTarget(placementId))
  page.connect('round-draw-requested', (_p: SelectedPage, placementId: string) => ctx.drawRound(placementId))
  page.connect('walk-preview-changed', (_p: SelectedPage, placementId: string, walksJson: string) =>
    ctx.previewWalk(placementId, walksJson),
  )
}
