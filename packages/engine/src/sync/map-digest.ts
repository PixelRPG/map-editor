import { isLayerDataVisible } from '../services/layer-visibility.ts'
import { boundsOf } from '../services/map-bounds.ts'
import type { LayerData } from '../types/data/LayerData.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { MapData } from '../types/data/MapData.ts'

/**
 * A short fingerprint of everything a command can change on a map: its size,
 * layers, tiles, things and zones. Two people whose fingerprints differ see different
 * maps. What travels as a `__project/*` op (name, music, mood, sprite
 * sets, atlas place) is left out, because it has its own order on the wire.
 *
 * An absent field and its default count as the same: which of the two a map
 * holds depends on who opened it, not on what is on it.
 */
export function mapDigest(map: MapData): string {
  const parts = [
    stableText(boundsOf(map)),
    ...map.layers.map(layerText),
    ...byId(map.objectPlacements ?? []).map(stableText),
    ...byId(map.zones ?? []).map(stableText),
  ]
  return fingerprint(parts.join('\n'))
}

function layerText(layer: LayerData): string {
  const { sprites = [], ...rest } = layer
  const cells = sprites
    .map((sprite, index) => ({ sprite, index }))
    // Stacked sprites of one cell keep their order: it is what is seen.
    .sort((a, b) => a.sprite.y - b.sprite.y || a.sprite.x - b.sprite.x || a.index - b.index)
    .map(({ sprite }) => stableText(sprite))
  const head = stableText({
    ...rest,
    plane: layer.plane ?? DEFAULT_LAYER_PLANE,
    visible: isLayerDataVisible(layer),
    locked: layer.locked ?? false,
  })
  return `${head}:${cells.join()}`
}

function byId<T extends { id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** JSON with sorted keys, so the order fields were written in does not matter. */
export function stableText(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  )
}

/** Two 32-bit FNV-1a rounds: a chance match hides a difference, so one alone is a little short. */
export function fingerprint(text: string): string {
  let a = 0x811c9dc5
  let b = 0x1234567
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 0x01000193)
    b = Math.imul(b ^ code, 0x5bd1e995) + i
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`
}
