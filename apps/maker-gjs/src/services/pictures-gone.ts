import {
  type EntityState,
  isInBounds,
  isLayerDataVisible,
  type MapData,
  placementOwner,
  type SpriteSetData,
} from '@pixelrpg/engine'

import { firstStep, type LinkRow, listsIn, ownValues, withoutSteps } from './link-row.ts'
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

/** Whatever of something can name a picture. */
interface Holder {
  readonly states?: readonly EntityState[]
  readonly [part: string]: unknown
}

/**
 * Every thing, item and scene that names a picture that is gone, and each thing
 * on a map that does so by itself. The link leads to where another is chosen.
 */
export function picturesGone(input: UsageOwnersInput, gone: GonePictures): UsageOwnerRow[] {
  const { project, maps } = input
  const rowOf = usageOwnerLookup(input)
  const row = (holder: Holder, place: UsagePlace): UsageOwnerRow[] => {
    if (!gone.isIn(holder)) return []
    const { link, ...owner } = rowOf(place)
    return [{ ...owner, link: link && { ...link, row: placeIn(holder, gone) } }]
  }
  const inProject = (kind: 'thing' | 'item' | 'routine', id: string): UsagePlace => ({
    mapId: null,
    placementId: null,
    owner: { kind, id },
  })
  return [
    ...(project.entityLibrary ?? []).flatMap(({ id, components, states }) =>
      row({ components, states }, inProject('thing', id)),
    ),
    ...(project.items ?? []).flatMap((item) => row({ item }, inProject('item', item.id))),
    ...(project.routines ?? []).flatMap(({ id, actions }) => row({ actions }, inProject('routine', id))),
    ...maps.flatMap(({ id: mapId, objectPlacements = [] }) =>
      objectPlacements.flatMap((placement) => {
        const { id: placementId, inline, overrides } = placement
        const components = [...(inline?.components ?? []), ...(overrides?.components ?? [])]
        return row({ components, states: inline?.states }, { mapId, placementId, owner: placementOwner(placement) })
      }),
    ),
  ]
}

/**
 * Its own look comes first: that is what everybody misses. Of a state the page
 * shows what the thing looks like then and not what it does, so for one of its
 * steps the state itself is as near as one gets.
 */
function placeIn(holder: Holder, gone: GonePictures): LinkRow {
  const { states = [], ...own } = holder
  if (gone.isIn(withoutSteps(own))) return { kind: 'picture' }
  const place = firstStep(listsIn(own), (action) => gone.isIn(ownValues(action)))
  if (place) return { kind: 'picture', place }
  const state = states.find((one) => gone.isIn(one))
  return state && !gone.isIn(withoutSteps(state)) ? { kind: 'state', state: state.id } : { kind: 'picture' }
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
