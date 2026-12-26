import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import type { LayerDescriptor } from '@pixelrpg/gjs'

import { writeJsonFile } from './file-io.ts'

/** Where the person was working in one map: camera and active layer. */
export interface MapPlace {
  mapId: string
  x: number
  y: number
  zoom: number
  layerId: string | null
}

/**
 * Per project (the absolute path of its `game-project.json`, so a fresh copy
 * starts fresh), the maps worked in, last used first. Local state like the
 * atlas camera: it is this person's view, not project content.
 */
export type MapPlaceStore = Record<string, readonly MapPlace[]>

/** The file would otherwise grow for every project ever opened. */
const MAX_PROJECTS = 32

function storePath(): string {
  return GLib.build_filenamev([GLib.get_user_data_dir(), 'pixelrpg', 'map-places.json'])
}

function isMapPlace(value: unknown): value is MapPlace {
  if (typeof value !== 'object' || value == null) return false
  const place = value as MapPlace
  return (
    typeof place.mapId === 'string' &&
    Number.isFinite(place.x) &&
    Number.isFinite(place.y) &&
    Number.isFinite(place.zoom) &&
    place.zoom > 0 &&
    (place.layerId === null || typeof place.layerId === 'string')
  )
}

/** Anything damaged is dropped, which reads as "never opened". */
export function parseMapPlaces(text: string): MapPlaceStore {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed == null || Array.isArray(parsed)) return {}
    const store: MapPlaceStore = {}
    for (const [path, places] of Object.entries(parsed)) {
      if (Array.isArray(places)) store[path] = places.filter(isMapPlace)
    }
    return store
  } catch (error) {
    console.warn('[MapPlacesStore] Failed to parse:', error)
    return {}
  }
}

/** Record `place` as the last used map of `path`. */
export function withMapPlace(store: MapPlaceStore, path: string, place: MapPlace): MapPlaceStore {
  const places = [place, ...(store[path] ?? []).filter((other) => other.mapId !== place.mapId)]
  const projects = Object.entries(store).filter(([key]) => key !== path)
  projects.push([path, places])
  return Object.fromEntries(projects.slice(-MAX_PROJECTS))
}

/** The project's maps, last used first; a map that is gone is not listed. */
export function mapsByLastUse<T extends { id: string }>(maps: readonly T[], places: readonly MapPlace[]): T[] {
  const rank = new Map(places.map((place, index) => [place.mapId, index]))
  return [...maps].sort((a, b) => (rank.get(a.id) ?? places.length) - (rank.get(b.id) ?? places.length))
}

type OpenableLayer = Pick<LayerDescriptor, 'id' | 'visible' | 'locked' | 'plane'>

/**
 * The remembered layer if the map still has it. Otherwise the lowest one that
 * is neither hidden nor locked: the ground, where the tiles are that Erase,
 * Pick and Fill are tried on first. A higher layer is often empty.
 */
export function layerToOpen(layers: readonly OpenableLayer[], remembered: string | null | undefined): string | null {
  const known = layers.find((layer) => layer.id === remembered)
  if (known) return known.id
  const usable = layers.find(({ visible, locked }) => visible && !locked)
  return (usable ?? layers[0])?.id ?? null
}

/**
 * Where the Thing tool works while the person has chosen no layer: the topmost
 * usable one at the hero's height. A thing on the ground is a rug, the hero
 * walks over it. `null` = the map has none.
 */
export function layerForThings(layers: readonly OpenableLayer[]): string | null {
  return layers.findLast(({ visible, locked, plane }) => visible && !locked && plane === 'hero')?.id ?? null
}

/**
 * Where the app lays a thing nobody chose a layer for: the active one, else the
 * next that is shown and not locked. One at the hero's height comes first, the
 * roofs last, because they would cover it. `null` = all are locked or hidden.
 */
export function layerToLayOn(layers: readonly OpenableLayer[], active: string | null): string | null {
  const open = layers.filter(({ visible, locked }) => visible && !locked)
  const layer =
    open.find(({ id }) => id === active) ??
    open.find(({ id }) => id === layerForThings(open)) ??
    open.findLast(({ plane }) => plane !== 'overlay') ??
    open[0]
  return layer?.id ?? null
}

function readStore(): MapPlaceStore {
  try {
    const file = Gio.File.new_for_path(storePath())
    if (!file.query_exists(null)) return {}
    const [ok, bytes] = file.load_contents(null)
    return ok ? parseMapPlaces(new TextDecoder().decode(bytes)) : {}
  } catch (error) {
    console.warn('[MapPlacesStore] Failed to read:', error)
    return {}
  }
}

export function loadMapPlaces(path: string): readonly MapPlace[] {
  return readStore()[path] ?? []
}

/** Best-effort: losing a place costs one scroll. */
export function saveMapPlace(path: string, place: MapPlace): void {
  writeJsonFile(storePath(), withMapPlace(readStore(), path, place))
}
