import { isInBounds, isLayerDataVisible, type MapData, placementOwner, type SpriteSetData } from '@pixelrpg/engine'

import type { CountOnMap } from './things-gone.ts'
import { type UsageOwnerRow, type UsageOwnersInput, type UsagePlace, usageOwnerLookup } from './usage-owner.model.ts'

/** The fields with which something says what it looks like. */
interface Naming {
  readonly spriteSetId?: unknown
  readonly spriteId?: unknown
  readonly animationId?: unknown
}

type Sheet = Partial<Pick<SpriteSetData, 'sprites' | 'animations' | 'characterAnimations'>>

/**
 * Tells whether a picture somebody chose is gone, with its sheet or out of it.
 * One without a sheet was never chosen, and one of a sheet that did not load
 * (`unread`) may be there again: neither is gone.
 */
export class GonePictures {
  private readonly _sheets: ReadonlyMap<string, { sprites: ReadonlySet<unknown>; animations: ReadonlySet<unknown> }>

  constructor(
    sheets: Iterable<readonly [id: string, sheet: Sheet | null | undefined]>,
    private readonly _unread: ReadonlySet<string> = new Set(),
  ) {
    this._sheets = new Map(
      [...sheets].map(([id, sheet]) => [
        id,
        {
          sprites: new Set(sheet?.sprites?.map((sprite) => sprite.id)),
          animations: new Set([...(sheet?.animations ?? []), ...(sheet?.characterAnimations ?? [])].map((a) => a.id)),
        },
      ]),
    )
  }

  isGone({ spriteSetId, spriteId, animationId }: Naming): boolean {
    if (typeof spriteSetId !== 'string' || spriteSetId === '' || this._unread.has(spriteSetId)) return false
    const sheet = this._sheets.get(spriteSetId)
    if (!sheet) return true
    // Of an animation that is gone the still picture stays.
    return typeof spriteId === 'number' && !sheet.sprites.has(spriteId) && !sheet.animations.has(animationId)
  }

  /** Whether one is gone anywhere in `value`, at any depth. */
  isIn(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false
    return this.isGone(value) || Object.values(value).some((inner) => this.isIn(inner))
  }
}

/** Every thing, item and scene that names a picture that is gone, and each thing on a map that does so by itself. */
export function picturesGone(input: UsageOwnersInput, gone: GonePictures): UsageOwnerRow[] {
  const { project, maps } = input
  const inProject = (kind: 'thing' | 'item' | 'routine', id: string): UsagePlace => ({
    mapId: null,
    placementId: null,
    owner: { kind, id },
  })
  const places: UsagePlace[] = [
    ...(project.entityLibrary ?? [])
      .filter(({ components, states }) => gone.isIn([components, states]))
      .map(({ id }) => inProject('thing', id)),
    ...(project.items ?? []).filter((item) => gone.isIn(item)).map(({ id }) => inProject('item', id)),
    ...(project.routines ?? []).filter(({ actions }) => gone.isIn(actions)).map(({ id }) => inProject('routine', id)),
    ...maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
      objectPlacements
        .filter(({ inline, overrides }) => gone.isIn([inline?.components, inline?.states, overrides?.components]))
        .map((placement) => ({ mapId, placementId: placement.id, owner: placementOwner(placement) })),
    ),
  ]
  return places.map(usageOwnerLookup(input))
}

/** On how many cells of each map lies a tile whose picture is gone. A layer the game does not show is left out. */
export function tilesGone(maps: readonly MapData[], gone: GonePictures): CountOnMap[] {
  return maps.flatMap((map) => {
    const cells = new Set<string>()
    for (const layer of map.layers ?? []) {
      if (!isLayerDataVisible(layer)) continue
      for (const sprite of layer.sprites ?? []) {
        if (isInBounds(map, sprite.x, sprite.y) && gone.isGone(sprite)) cells.add(`${sprite.x},${sprite.y}`)
      }
    }
    return cells.size > 0 ? [{ mapId: map.id, count: cells.size }] : []
  })
}
