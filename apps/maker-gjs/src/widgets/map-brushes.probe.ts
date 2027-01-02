/** The widget half of `map-brushes.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import '@gjsify/dom-elements/register'
import '@gjsify/webrtc/register'

import Adw from '@girs/adw-1'
import type Gdk from '@girs/gdk-4.0'
import type { TileStamp } from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import type { BrushPage, Engine, RecentTiles, SheetSpan } from '@pixelrpg/gjs'

import { type LoadedProject, loadProjectAsAtlas } from '../services/project-loader.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
// The barrel: it registers every type the view's template names.
import { SceneEditorView } from './index.ts'

const MAP = 'blank-scene'
/** Where the map counts the tiles of its second sheet from. */
export const SECOND = 65536
/** The sheet of the grounds somebody made. */
export const OWN = 'own-grounds'
/** The sheet with the grounds, 57 tiles wide; a tree on it, one tile wide and two high, and its first tile. */
export const COLUMNS = 57
export const TREE = { col: 13, row: 10, columns: 1, rows: 2 }
export const TRUNK = TREE.row * COLUMNS + TREE.col

/** What the page, the strip and the badge were told last. */
interface Shown {
  tile: number | null
  block: object | null
  ground: string | null
  grounds: readonly string[]
  /** How many pictures the chip of each ground has. */
  groundPictures: readonly number[]
  sheet: string | null
  walls: ReadonlyMap<number, unknown> | null
  building: string | null
  canPull: boolean
  strip: readonly string[]
  /** Whether the first brush of the strip is drawn. */
  isStripDrawn: boolean
  ring: string | null
}

interface Parts {
  _pages: { brush: BrushPage }
  _editor: {
    brushLabel: string
    brushBadge: { tilePaintable: Gdk.Paintable | null }
    recentTiles: RecentTiles
  }
}

/** Write down what a method of a part is told, and let it do its work. */
function listen<T extends object, K extends keyof T>(part: T, name: K, heard: (...told: never[]) => void): void {
  const method = part[name] as unknown as (...told: unknown[]) => unknown
  Object.defineProperty(part, name, {
    configurable: true,
    value: (...told: unknown[]) => {
      ;(heard as (...told: unknown[]) => void)(...told)
      return method.apply(part, told)
    },
  })
}

/** What is in the hand, as the engine keeps it: one of the three. */
interface Held {
  readonly tile: number | null
  readonly ground: { readonly spriteSetId: string; readonly terrainId: string } | null
  readonly stamp: TileStamp | null
}
const NOTHING: Held = { tile: null, ground: null, stamp: null }

/** The view of a map with two sheets, over an engine that only keeps the brush. */
export async function openBrushes() {
  Adw.init()
  const view = new SceneEditorView()
  const parts = view as unknown as Parts
  const { brush } = parts._pages
  const { recentTiles, brushBadge } = parts._editor
  const shown: Shown = {
    tile: null,
    block: null,
    ground: null,
    grounds: [],
    groundPictures: [],
    sheet: null,
    walls: null,
    building: null,
    canPull: false,
    strip: [],
    isStripDrawn: false,
    ring: null,
  }
  const note = (told: Partial<Shown>): void => void Object.assign(shown, told)
  let stopsAsked = 0
  const worded: string[] = []
  listen(brush, 'selectTile', (id: number | null) => note({ tile: id }))
  listen(brush, 'selectStamp', (span: object | null) => note({ block: span }))
  listen(brush, 'selectTerrain', (id: string | null) => note({ ground: id }))
  listen(brush, 'selectTileset', (id: string) => note({ sheet: id }))
  listen(brush, 'setTerrains', (chips: readonly { id: string; tiles: readonly unknown[] }[], id: string | null) => {
    shown.grounds = chips.map((chip) => chip.id)
    shown.groundPictures = chips.map(({ tiles }) => tiles.filter(Boolean).length)
    shown.ground = id
  })
  listen(brush, 'setSheet', (_texture: unknown, _grid: unknown, walls: Shown['walls']) => note({ walls: walls }))
  listen(brush, 'setCollision', (walls: Shown['walls']) => note({ walls: walls }))
  listen(brush, 'setPictures', (id: string) => void worded.push(id))
  listen(brush, 'setBuilding', (held: { id: string } | null) => note({ building: held?.id ?? null }))
  listen(brush, 'setCanPull', (canPull: boolean) => note({ canPull: canPull }))
  listen(brush, 'setBrushStops', () => void stopsAsked++)
  listen(recentTiles, 'setBrushes', (brushes: readonly { key: string; tile?: { paintable: unknown } }[]) => {
    shown.strip = brushes.map(({ key }) => key)
    shown.isStripDrawn = Boolean(brushes[0]?.tile?.paintable)
  })
  listen(recentTiles, 'setActive', (key: string | null) => note({ ring: key }))

  let hand = NOTHING
  let zone: object | null = null
  const engine = {
    excalibur: {
      getActiveTile: () => hand.tile,
      getActiveStamp: () => hand.stamp,
      getActiveTerrain: () => hand.ground,
      getBrushStops: () => null,
      getActiveLayer: () => null,
      getSelectedPlacements: () => [],
      previewWalk: () => {},
    },
    getActiveZone: () => zone,
    setActiveTile: (tile: number) => (hand = { ...NOTHING, tile }),
    setActiveStamp: (stamp: TileStamp) => (hand = { ...NOTHING, tile: stamp.spriteIds[0], stamp }),
    setActiveTerrain: (ground: Held['ground']) => (hand = { ...NOTHING, ground }),
    setActiveLayer: () => {},
    setObjectBrush: () => {},
    setCoveredAreas: () => {},
    setViewportInset: () => {},
  }
  view.setEngineWidget(null, engine as unknown as Engine)

  const project = await loadProjectAsAtlas(`${TEMPLATES_ROOT}/blank-starter/game-project.json`)
  const map = project.resource.maps.get(MAP)?.mapData
  if (!map) throw new Error('the blank starter has no map')
  map.spriteSets = [
    ...(map.spriteSets ?? []).filter(({ id }) => id === 'roguelike'),
    { id: 'plum', path: '', type: 'spriteset', firstGid: SECOND },
  ]
  const memory = new Map<string, readonly string[]>()
  const held = handOf(view)
  held.memory = {
    load: (_path, sheet) => [...(memory.get(sheet) ?? [])],
    save: (_path, sheet, keys) => void memory.set(sheet, keys),
  }
  /** Another map has a session of its own: nothing is in the hand there. */
  const open = async () => {
    hand = NOTHING
    await view.populateFromProject(project, MAP)
  }
  await open()
  view.setActiveTool('pencil')

  return {
    view,
    /** What the parts that take a brush are called on. */
    brushes: view.brushes,
    project,
    shown,
    worded,
    memory,
    open,
    hand: () => hand,
    engine,
    /** Somebody puts the sheet on the map and wants to paint with it. */
    addSheet: (spriteSetId: string) => view.showAddedTileset(project, MAP, spriteSetId),
    label: () => parts._editor.brushLabel,
    badge: () => brushBadge.tilePaintable,
    /** How often it was asked where the brush stops. */
    stopsAsked: () => stopsAsked,
    editZone: (id: string | null) => {
      zone = id === null ? null : { zoneId: id }
      view.refreshZones()
    },
    /** The map is being opened and fills its pages with the sheet. */
    fillWith: (spriteSetId: string) => view.loadTileset(project, spriteSetId, map.spriteSets, true),
    load: (spriteSetId: string) => view.loadTileset(project, spriteSetId, map.spriteSets),
    /** Say which tiles of a sheet are one picture, before the page had it. */
    joinTiles: (spriteSetId: string, pieces: SheetSpan[]) => {
      const data = project.resource.spriteSets.get(spriteSetId)?.data
      if (!data) throw new Error(`there is no sheet ${spriteSetId}`)
      data.pieces = pieces
    },
    tapTile: (id: number) => brush.emit('tile-selected', id),
    /** Something on a sheet that is beside the open one. */
    tapBeside: (spriteSetId: string, span: SheetSpan, indices: number[]) =>
      brush.emit('picked-beside', { spriteSetId, span, indices }),
    dragTree: () => {
      brush.emit('tile-selected', TRUNK)
      brush.emit('stamp-selected', { span: TREE, indices: [TRUNK, TRUNK + COLUMNS] } as never)
    },
    tapStrip: (key: string) => recentTiles.emit('brush-selected', key),
    colour: (part: string, colour: number) => brush.emit('building-colour-selected', part, colour),
    grounds: () => sheetOf(project).terrains ?? [],
    /** Somebody has made these grounds, and the map has their sheet or not. */
    makeGrounds: (ids: readonly string[], isOnMap: boolean) => {
      const like = project.resource.spriteSets.get('roguelike')
      if (!like?.data) throw new Error('the blank starter has no sheet')
      const [terrain] = like.data.terrains ?? []
      const terrains = ids.map((id) => ({ ...terrain, id, name: `My ${id}` }))
      const own = Object.create(like, { data: { value: { ...like.data, id: OWN, terrains } } })
      project.resource.spriteSets.set(OWN, own)
      map.spriteSets = (map.spriteSets ?? []).filter(({ id }) => id !== OWN)
      if (isOnMap) map.spriteSets.push({ id: OWN, path: '', type: 'spriteset', firstGid: 2 * SECOND })
    },
    /** Until the badge has another picture than `before`. */
    newBadge: (before: Gdk.Paintable | null) => until(() => brushBadge.tilePaintable !== before),
  }
}

const sheetOf = (project: LoadedProject) => {
  const sheet = project.resource.spriteSets.get('roguelike')?.data
  if (!sheet) throw new Error('the blank starter has no sheet')
  return sheet
}

type Hand = {
  memory: { load(path: string, sheet: string): string[]; save(p: string, s: string, k: readonly string[]): void }
}
const handOf = (view: SceneEditorView) => view.brushes.hand as Hand

/** One tile of the sheet with the grounds, taken from a map. */
export const piece = (spriteId: number): TileStamp => ({
  columns: 1,
  rows: 1,
  spriteIds: [spriteId + 1],
  piece: {
    mapId: MAP,
    layers: [{ layerId: 'l', plane: 'ground', level: 0, cells: [[{ spriteSetId: 'roguelike', spriteId }]] }],
  },
})
