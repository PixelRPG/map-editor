import type { SpriteSetResource } from '@pixelrpg/engine'

import { bridgeTilesOf, groundsOnWater } from '../../services/ground-on-water.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import { writeTileBridge } from '../../services/project-store-sprite-sets.ts'
import type { Asked } from '../asked.ts'
import { eachOf } from './faults.ts'
import type { MapCanvas, Sheets } from './map-canvas.ts'
import type { Palette } from './palette.ts'
import type { Stroke } from './strokes.ts'
import type { Work } from './work.ts'

/** Tiles of a ground that carry whoever walks there from now on, or with `on` false no more. */
export interface BridgeChange {
  readonly spriteSetId: string
  /** What the ground is called. */
  readonly name: string
  readonly tileIds: readonly number[]
  readonly on: boolean
}

/** Makes the grounds named in `bridge` ones to walk on over water, as the answer to the maker's question does. */
export function giveBridges(asked: Asked, palette: Palette, { names, sheets }: Work): void {
  const at = asked.nameOf('bridge')
  eachOf(asked.texts('bridge') ?? [], (name) => {
    const paint = palette.find(name, at)
    if (paint.kind !== 'terrain')
      return asked.refuse('bridge', `takes a ground whose edges join, and "${name}" is none`)
    const { spriteSetId, terrainId } = paint.terrain
    const sheet = sheets.get(spriteSetId)
    const terrain = sheet?.data?.terrains?.find(({ id }) => id === terrainId)
    if (!sheet?.data || !terrain) return
    const tileIds = bridgeTilesOf(sheet.data, terrain).filter((id) => !carries(sheet, id))
    if (tileIds.length === 0) return
    const change = { spriteSetId, name: paint.name, tileIds, on: true }
    names.draft.bridges.push(change)
    // What comes further down in the call already walks on them.
    sheets.set(spriteSetId, withBridges(sheet, change))
  })
}

/** The same in the game, for friends as well. */
export const changeBridges = (store: ProjectStore, { spriteSetId, tileIds, on }: BridgeChange): unknown =>
  store.sheets.setTileBridges(spriteSetId, tileIds, on)

/** What takes `change` back; the tiles somebody has changed since stay. */
export function bridgesTakenBack(change: BridgeChange, sheets: Sheets): BridgeChange[] {
  const sheet = sheets.get(change.spriteSetId)
  const tileIds = change.tileIds.filter((id) => sheet && carries(sheet, id) === change.on)
  return tileIds.length > 0 ? [{ ...change, tileIds, on: !change.on }] : []
}

export const bridgeTold = ({ name, on }: BridgeChange): string =>
  on ? `${name} is a bridge now, on every map: one walks on it over water` : `${name} is no bridge any more`

/** What was painted as land and is none: the brush leaves the water under it, and that stops everybody. */
export function waterBelow(strokes: readonly Stroke[], { resource, map }: MapCanvas): string[] {
  const laid = strokes.flatMap(({ paint, tiles }) => (paint.kind === 'terrain' ? tiles : []))
  const names = groundsOnWater(resource, [...new Map(laid.map((tile) => [`${tile.x},${tile.y}`, tile])).values()])
  if (names.length === 0) return []
  const grounds = [...new Set(names)]
  const way = JSON.stringify({ paint: map.id, bridge: grounds.length === 1 ? grounds[0] : grounds })
  return [
    `Water under ${grounds.join(' and ')} stops everybody on ${names.length} ${names.length === 1 ? 'tile' : 'tiles'}. Should it be a bridge? ${way}. ` +
      'The water still shows between two grounds then. For an island rather take land as the "ground" of the map, and paint the water round it.',
  ]
}

const carries = ({ data }: SpriteSetResource, spriteId: number): boolean =>
  data?.sprites.find(({ id }) => id === spriteId)?.tileProperties?.carries === true

/** The sheet with these bridges; the one of the game stays as it is. */
function withBridges(sheet: SpriteSetResource, { tileIds, on }: BridgeChange): SpriteSetResource {
  const meant = new Set(tileIds)
  const sprites = sheet.data.sprites.map((sprite) => {
    if (!meant.has(sprite.id)) return sprite
    const own = structuredClone(sprite)
    writeTileBridge(own, on)
    return own
  })
  return Object.create(sheet, { data: { value: { ...sheet.data, sprites } } }) as SpriteSetResource
}
