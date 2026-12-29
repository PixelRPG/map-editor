/**
 * The preview / click equality on a LARGE map.
 *
 * `hover-overlays.spec.ts` proves the wiring on a 6 × 4 grid; this
 * suite drives the same overlays over `large-map.fixture.ts`
 * (176 × 148, about 16,000 ground sprites) and asserts,
 * origin by origin, that the cells the fill preview highlights are the
 * cells the click repaints — and for the eraser, that what the preview
 * promises is what the erase removes. This is the invariant a second
 * flood-fill traversal would break.
 *
 * Named origins cover the shapes a screenshot never reaches together —
 * a region with a hole, a region bounded by the map edge, an isolated
 * cell, a no-op click, a locked layer — and diff the SHADOW the real
 * command wrote, not its payload. A sweep over every region of both
 * painted layers then compares the preview with the click builder's
 * cell list (the list `FillTileCommand.apply` iterates), which keeps the
 * whole map's worth of regions under a second.
 */

import { describe, expect, it } from '@gjsify/unit'
import { type Actor, type Entity, EventEmitter, type Scene, TileMap } from 'excalibur'

import { ActiveLayerComponent } from '../components/active-layer.component.ts'
import { ActiveTileComponent } from '../components/active-tile.component.ts'
import { ActiveToolComponent } from '../components/active-tool.component.ts'
import { MapEditorComponent, type TileSpriteRef } from '../components/map-editor.component.ts'
import { TileMapPlaneComponent } from '../components/tilemap-plane.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene } from '../scenes/map.scene.ts'
import { previewedErase } from '../services/eraser-preview.ts'
import { previewedFillRegion } from '../services/fill-preview.ts'
import type { GridCell } from '../services/flood-fill.ts'
import { getSpritesAt, setInitialSprites, setSpritesAt } from '../services/map-editor-shadow.service.ts'
import { computeRegionBounds } from '../services/region-geometry.ts'
import { resolveEditLayer } from '../services/tile-edit-target.ts'
import { buildTileFillCommand } from '../services/tile-fill.service.ts'
import { findTileMapForLayer, makeTilePaintCommand, snapshotPreviousSprites } from '../services/tile-paint.service.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import {
  DEEP_WATER_SPRITE,
  EMPTY,
  ISLAND,
  LONELY_SAND,
  largeMap,
  POND,
  SAND_SPRITE,
} from '../utils/large-map.fixture.ts'
import { SessionState } from '../utils/session-state.ts'
import { HoverOverlays } from './hover-overlays.ts'

const GROUND = 'layer_ground'
const OVERLAY = 'layer_overlay'
const LARGE = largeMap()
/** The sheet `forest` starts at 1, `water` at 1025. */
const SAND = SAND_SPRITE + 1
const DEEP_WATER = DEEP_WATER_SPRITE + 1025
const { columns: COLUMNS, rows: ROWS } = LARGE
/** The top of the pond, clear of its corners. */
const WATER = { x: ISLAND.x, y: POND.y }
/** A cell of the empty margin that gets something of another layer. */
const OVERPAINTED = { x: EMPTY.x, y: EMPTY.y + 1 }

interface Fixture {
  scene: MapScene
  tileMap: TileMap
  editor: MapEditorComponent
  mapResource: MapResource
  events: EventEmitter<EngineEventMap>
  overlays: HoverOverlays
  fillActor: Actor
  eraserActor: Actor
  layer: { locked?: boolean }
}

/** A sprite set that defines `count` tiles — all `findSpriteInfoForTileId` reads of one. */
function spriteTable(count: number): { data: { sprites: Array<{ id: number; col: number; row: number }> } } {
  return { data: { sprites: Array.from({ length: count }, (_, id) => ({ id, col: id, row: 0 })) } }
}

/**
 * One tilemap per plane the map uses, each holding its layers' refs —
 * what `buildPlaneTileMaps` + the shadow routing produce for the real
 * scene, so `findTileMapForLayer` resolves every layer under test.
 */
function makeFixture(): Fixture {
  const planes = new Map<string, { tileMap: TileMap; editor: MapEditorComponent; refs: Map<string, TileSpriteRef[]> }>()
  for (const layer of LARGE.layers) {
    const plane = layer.plane ?? 'ground'
    let entry = planes.get(plane)
    if (!entry) {
      const tileMap = new TileMap({ tileWidth: 16, tileHeight: 16, columns: COLUMNS, rows: ROWS })
      tileMap.addComponent(new TileMapPlaneComponent(plane as 'ground'))
      const editor = new MapEditorComponent()
      tileMap.addComponent(editor)
      entry = { tileMap, editor, refs: new Map() }
      planes.set(plane, entry)
    }
    for (const s of layer.sprites ?? []) {
      const key = `${s.x},${s.y}`
      const refs = entry.refs.get(key) ?? []
      refs.push({ spriteSetId: s.spriteSetId, spriteId: s.spriteId, layerId: layer.id })
      entry.refs.set(key, refs)
    }
  }
  for (const { editor, refs } of planes.values()) setInitialSprites(editor, refs)
  const ground = planes.get('ground')
  if (!ground) throw new Error('the large map has no ground-plane layer')
  const { tileMap, editor } = ground

  // Layers keep a live `locked` flag the lock case flips; sprites are
  // dropped from the data — the shadow above is the editor's copy.
  const layers = LARGE.layers.map((l) => ({
    id: l.id,
    name: l.name,
    visible: l.visible,
    plane: l.plane,
    locked: false,
  }))
  const mapResource = {
    mapData: {
      id: LARGE.id,
      columns: COLUMNS,
      rows: ROWS,
      tileWidth: LARGE.tileWidth,
      tileHeight: LARGE.tileHeight,
      spriteSets: LARGE.spriteSets,
      layers,
      objectPlacements: [],
    },
    getFirstLayerId: () => GROUND,
    getAllSpriteSetResources: () =>
      new Map([
        ['forest', spriteTable(32 * 32)],
        ['water', spriteTable(6 * 5)],
      ]),
    // No graphics in a headless apply: the tile rebuild skips a set it cannot resolve.
    getSpriteSetResource: () => undefined,
    refreshTileSolidFromEditor: () => {},
    // biome-ignore lint/suspicious/noExplicitAny: stub carries only what the preview + commands read
  } as any as MapResource

  const entities: Entity[] = [...planes.values()].map((p) => p.tileMap)
  const scene = Object.create(MapScene.prototype) as MapScene
  Object.assign(scene, {
    mapResource,
    entityLibrary: [],
    add(entity: Entity) {
      entities.push(entity)
    },
    world: { entityManager: { entities } },
  })
  const events = new EventEmitter<EngineEventMap>()
  const overlays = new HoverOverlays()
  overlays.attach(scene as unknown as Scene, events)
  const actorNamed = (name: string) => entities.find((e) => e.name === name) as Actor
  SessionState.set(scene, new ActiveLayerComponent(GROUND))
  return {
    scene,
    tileMap,
    editor,
    mapResource,
    events,
    overlays,
    fillActor: actorNamed('fill-region-preview'),
    eraserActor: actorNamed('eraser-preview'),
    layer: layers[0],
  }
}

const key = (c: GridCell) => `${c.x},${c.y}`
const keys = (cells: readonly GridCell[]) => new Set(cells.map(key))
const sameCells = (a: readonly GridCell[], b: readonly GridCell[]) => {
  const ka = keys(a)
  const kb = keys(b)
  return ka.size === kb.size && [...ka].every((k) => kb.has(k))
}

function groundSignature(editor: MapEditorComponent, x: number, y: number): string {
  return getSpritesAt(editor, x, y, GROUND)
    .map((r) => `${r.spriteSetId}#${r.spriteId}`)
    .join('|')
}

/** The ground signature of every occupied cell — cheap to diff, independent of any command payload. */
function groundSnapshot(editor: MapEditorComponent): Map<string, string> {
  const snapshot = new Map<string, string>()
  for (const k of Object.keys(editor.sprites)) {
    const comma = k.indexOf(',')
    const sig = groundSignature(editor, Number(k.slice(0, comma)), Number(k.slice(comma + 1)))
    if (sig) snapshot.set(k, sig)
  }
  return snapshot
}

/** Cells whose ground signature differs between two snapshots. */
function changedCells(before: Map<string, string>, after: Map<string, string>): GridCell[] {
  const changed: GridCell[] = []
  for (const k of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(k) !== after.get(k)) {
      const comma = k.indexOf(',')
      changed.push({ x: Number(k.slice(0, comma)), y: Number(k.slice(comma + 1)) })
    }
  }
  return changed
}

function armFill(f: Fixture, tileId: number, x: number, y: number): readonly GridCell[] | null {
  SessionState.set(f.scene, new ActiveToolComponent('fill'))
  SessionState.set(f.scene, new ActiveTileComponent(tileId))
  f.overlays.setHover({ tileMap: f.tileMap, coords: { x, y } })
  return previewedFillRegion(f.fillActor)
}

/** Run the click's command against the shadow and return the cells it changed; the command is reverted afterwards. */
function clickFill(f: Fixture, tileId: number, x: number, y: number): { painted: GridCell[]; noop: boolean } {
  const bounds = { columns: COLUMNS, rows: ROWS }
  const command = buildTileFillCommand(f.editor, f.mapResource, bounds, GROUND, x, y, tileId)
  if (!command) return { painted: [], noop: true }
  const before = groundSnapshot(f.editor)
  command.apply(f.scene as unknown as Scene)
  const painted = changedCells(before, groundSnapshot(f.editor))
  // Every painted cell now shows the fill tile — the SAME sprite the badge shows.
  const expected = tileId === SAND ? `forest#${SAND_SPRITE}` : `water#${DEEP_WATER_SPRITE}`
  expect(painted.every((c) => groundSignature(f.editor, c.x, c.y) === expected)).toBe(true)
  command.revert(f.scene as unknown as Scene)
  expect(changedCells(before, groundSnapshot(f.editor)).length).toBe(0)
  return { painted, noop: false }
}

export default async () => {
  await describe('fill preview = fill click, on a large map', async () => {
    await it('a pond with an island: the preview outlines the water and leaves the hole, and so does the click', async () => {
      const f = makeFixture()
      const shown = armFill(f, SAND, WATER.x, WATER.y)
      expect(shown).not.toBe(null)
      const region = shown ?? []
      const bounds = computeRegionBounds(region)
      // The island sits inside the bounding box but outside the region.
      expect(bounds).toStrictEqual(POND)
      expect(keys(region).has(key(ISLAND))).toBe(false)
      expect(region.every((c) => groundSignature(f.editor, c.x, c.y) === `water#${DEEP_WATER_SPRITE}`)).toBe(true)
      const { painted } = clickFill(f, SAND, WATER.x, WATER.y)
      expect(painted.length).toBe(region.length)
      expect(sameCells(painted, region)).toBe(true)
    })

    await it('the empty margin: a region of thousands of cells bounded by the map edge, previewed and painted alike', async () => {
      const f = makeFixture()
      const region = armFill(f, SAND, EMPTY.x, EMPTY.y) ?? []
      expect(region.length).toBeGreaterThan(5000)
      expect(computeRegionBounds(region)).toStrictEqual({ x: 0, y: 0, width: COLUMNS, height: ROWS })
      expect(region.some((c) => c.x === 0)).toBe(true)
      expect(region.some((c) => c.x === COLUMNS - 1)).toBe(true)
      expect(region.some((c) => c.y === ROWS - 1)).toBe(true)
      const { painted } = clickFill(f, SAND, EMPTY.x, EMPTY.y)
      expect(sameCells(painted, region)).toBe(true)
    })

    await it('an isolated cell: a one-cell preview and a one-cell paint', async () => {
      const f = makeFixture()
      expect(groundSignature(f.editor, LONELY_SAND.x, LONELY_SAND.y)).toBe(`forest#${SAND_SPRITE}`)
      const region = armFill(f, DEEP_WATER, LONELY_SAND.x, LONELY_SAND.y) ?? []
      expect([...keys(region)]).toStrictEqual([key(LONELY_SAND)])
      const { painted } = clickFill(f, DEEP_WATER, LONELY_SAND.x, LONELY_SAND.y)
      expect([...keys(painted)]).toStrictEqual([key(LONELY_SAND)])
    })

    await it('a cell that already shows the armed tile: no preview, and the click does nothing', async () => {
      const f = makeFixture()
      expect(armFill(f, SAND, LONELY_SAND.x, LONELY_SAND.y)).toBe(null)
      expect(clickFill(f, SAND, LONELY_SAND.x, LONELY_SAND.y).noop).toBe(true)
    })

    await it('a locked layer: no preview, and the click is refused', async () => {
      const f = makeFixture()
      expect(armFill(f, SAND, WATER.x, WATER.y)).not.toBe(null)
      f.layer.locked = true
      f.events.emit(EngineEvent.LAYER_FLAG_CHANGED, { layerId: GROUND, flag: 'locked', value: true })
      expect(previewedFillRegion(f.fillActor)).toBe(null)
      const verdict = resolveEditLayer({
        assistantPause: { mode: 'skip' },
        hasActiveMap: true,
        requestedLayerId: null,
        activeLayerId: GROUND,
        isLayerLocked: (id) => id === GROUND,
      })
      expect(verdict).toStrictEqual({ type: 'rejected', reason: 'layer-locked' })
    })

    await it('every region of both painted layers previews exactly what the click builds', async () => {
      const f = makeFixture()
      const bounds = { columns: COLUMNS, rows: ROWS }
      const summary: Record<string, { regions: number; largest: number; mismatches: number }> = {}
      for (const layerId of [GROUND, OVERLAY]) {
        SessionState.set(f.scene, new ActiveLayerComponent(layerId))
        const editor = findTileMapForLayer(f.scene, layerId)?.editor
        if (!editor) throw new Error(`no plane tilemap for ${layerId}`)
        const covered = new Set<number>()
        const stats = { regions: 0, largest: 0, mismatches: 0 }
        for (let y = 0; y < ROWS; y++) {
          for (let x = 0; x < COLUMNS; x++) {
            if (covered.has(y * COLUMNS + x)) continue
            const sprites = getSpritesAt(editor, x, y, layerId)
            const showsSand =
              sprites.length === 1 && sprites[0].spriteSetId === 'forest' && sprites[0].spriteId === SAND_SPRITE
            const tileId = showsSand ? DEEP_WATER : SAND
            const shown = armFill(f, tileId, x, y) ?? []
            const clicked = buildTileFillCommand(editor, f.mapResource, bounds, layerId, x, y, tileId)
            const built = clicked ? clicked.payload.cells.map((c) => ({ x: c.tileX, y: c.tileY })) : []
            if (shown.length === 0 || !sameCells(shown, built)) stats.mismatches++
            // The origin is always covered, even when nothing was shown:
            // a hidden preview must fail this test, not turn it into a
            // 26,048-origin crawl over a region of nearly as many cells.
            covered.add(y * COLUMNS + x)
            for (const c of shown) covered.add(c.y * COLUMNS + c.x)
            stats.regions++
            if (shown.length > stats.largest) stats.largest = shown.length
          }
        }
        summary[layerId] = stats
        expect(stats.mismatches).toBe(0)
        expect(stats.regions).toBeGreaterThan(1000)
        expect(stats.largest).toBeGreaterThan(5000)
      }
      console.log(`[hover-overlays.map] sweep: ${JSON.stringify(summary)}`)
    })
  })

  await describe('eraser preview = erase click, on a large map', async () => {
    function armErase(f: Fixture, x: number, y: number): boolean | null {
      SessionState.set(f.scene, new ActiveToolComponent('eraser'))
      f.overlays.setHover({ tileMap: f.tileMap, coords: { x, y } })
      return previewedErase(f.eraserActor)
    }
    function clickErase(f: Fixture, x: number, y: number): { removed: TileSpriteRef[]; changed: GridCell[] } {
      const previous = snapshotPreviousSprites(f.editor, GROUND, x, y)
      const command = makeTilePaintCommand(GROUND, x, y, null, previous)
      expect(command.kind).toBe('tile.erase')
      const before = groundSnapshot(f.editor)
      command.apply(f.scene as unknown as Scene)
      const changed = changedCells(before, groundSnapshot(f.editor))
      return { removed: previous.map((r) => ({ ...r, layerId: GROUND })), changed }
    }

    await it('promises a removal exactly where the active layer holds sprites, and the click removes that stack only', async () => {
      const f = makeFixture()
      // Give the water cell an overlay sprite too: the eraser must leave it alone.
      setSpritesAt(f.editor, WATER.x, WATER.y, OVERLAY, [{ spriteSetId: 'forest', spriteId: 26 }])
      expect(armErase(f, WATER.x, WATER.y)).toBe(true)
      const { removed, changed } = clickErase(f, WATER.x, WATER.y)
      expect(removed.map((r) => `${r.spriteSetId}#${r.spriteId}`)).toStrictEqual([`water#${DEEP_WATER_SPRITE}`])
      expect([...keys(changed)]).toStrictEqual([key(WATER)])
      expect(getSpritesAt(f.editor, WATER.x, WATER.y, GROUND).length).toBe(0)
      expect(getSpritesAt(f.editor, WATER.x, WATER.y, OVERLAY).length).toBe(1)
      // Without pointer motion the preview now says "nothing left here".
      f.events.emit(EngineEvent.COMMAND_EXECUTED, { command: { kind: 'tile.erase' } as never })
      expect(previewedErase(f.eraserActor)).toBe(false)
    })

    await it('promises nothing on an empty cell, and on a cell only another layer paints — and the click changes nothing', async () => {
      const f = makeFixture()
      expect(armErase(f, EMPTY.x, EMPTY.y)).toBe(false)
      expect(clickErase(f, EMPTY.x, EMPTY.y).changed.length).toBe(0)
      setSpritesAt(f.editor, OVERPAINTED.x, OVERPAINTED.y, OVERLAY, [{ spriteSetId: 'forest', spriteId: 26 }])
      expect(armErase(f, OVERPAINTED.x, OVERPAINTED.y)).toBe(false)
      expect(clickErase(f, OVERPAINTED.x, OVERPAINTED.y).changed.length).toBe(0)
      expect(getSpritesAt(f.editor, OVERPAINTED.x, OVERPAINTED.y, OVERLAY).length).toBe(1)
    })

    await it('a locked layer: no preview, and the click is refused', async () => {
      const f = makeFixture()
      expect(armErase(f, WATER.x, WATER.y)).toBe(true)
      f.layer.locked = true
      f.events.emit(EngineEvent.LAYER_FLAG_CHANGED, { layerId: GROUND, flag: 'locked', value: true })
      expect(previewedErase(f.eraserActor)).toBe(null)
      const verdict = resolveEditLayer({
        assistantPause: { mode: 'skip' },
        hasActiveMap: true,
        requestedLayerId: null,
        activeLayerId: GROUND,
        isLayerLocked: (id) => id === GROUND,
      })
      expect(verdict).toStrictEqual({ type: 'rejected', reason: 'layer-locked' })
    })
  })
}
