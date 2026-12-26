import type { MapData, SpriteSetData } from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'
import type { SheetEdits } from './sheet-edits.ts'
import type { SearchedSet } from './starter-names.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Bridges, stairs, ladders and open doors nobody can walk on: a game keeps its
 * own copy of the starter's sheet, and one made before `carries` was there has
 * them as walls.
 */
export interface OldBridges {
  readonly spriteSetId: string
  /** The tiles that are as they came with the game. What somebody changed is theirs. */
  readonly tileIds: readonly number[]
}

type Sprite = SpriteSetData['sprites'][number]
/** The starter's sheet a set is a copy of (`starterOf`). */
export type FindStarter = (set: SearchedSet) => SpriteSetData | null

/** The arches one could walk through before as well. All the others came as walls. */
const CAME_FREE = new Set([986, 987, 988, 993, 994, 995, 1000, 1001, 1002, 1007, 1008, 1009])

const carries = ({ tileProperties }: Sprite) => tileProperties?.carries === true

const isAsItCame = ({ id, solid, colliders, tileProperties }: Sprite) =>
  colliders === undefined && tileProperties === undefined && solid === (CAME_FREE.has(id) ? undefined : true)

/** The old bridges of the sheets where one of them is painted on a map, below the hero or beside. */
export function oldBridges(
  sets: Iterable<readonly [string, { readonly data: SpriteSetData | null; readonly path: string }]>,
  maps: readonly MapData[],
  starterOf: FindStarter,
): OldBridges[] {
  const layers = maps.flatMap((map) => map.layers).filter(({ plane }) => plane !== 'overlay')
  return [...sets].flatMap(([spriteSetId, { data, path }]) => {
    // With one bridge in it, it is the new sheet, or its owner makes them alone.
    if (!data || data.sprites.some(carries)) return []
    const ways = new Set(
      starterOf({ data, path })
        ?.sprites.filter(carries)
        .map(({ id }) => id),
    )
    const old = data.sprites.filter((sprite) => ways.has(sprite.id) && isAsItCame(sprite))
    const walls = new Set(old.filter(({ solid }) => solid).map(({ id }) => id))
    const isPainted = layers.some(({ sprites = [] }) =>
      sprites.some((sprite) => sprite.spriteSetId === spriteSetId && walls.has(sprite.spriteId)),
    )
    return isPainted ? [{ spriteSetId, tileIds: old.map(({ id }) => id) }] : []
  })
}

/** Make them what the starter's are today. Answers the way back, or `null` when there was nothing to do. */
export function mendOldBridges(
  store: Pick<ProjectStore, 'resource' | 'mapDatas'> & { readonly sheets: Pick<SheetEdits, 'changeTiles'> },
  starterOf: FindStarter,
): UndoOffer | null {
  const sets = store.resource?.spriteSets
  if (!sets) return null
  const offers = oldBridges(sets, store.mapDatas(), starterOf).flatMap(({ spriteSetId, tileIds }) => {
    const { data = null, path = '' } = sets.get(spriteSetId) ?? {}
    const today = new Map((data && starterOf({ data, path }))?.sprites.map((sprite) => [sprite.id, sprite]))
    const offer = store.sheets.changeTiles(spriteSetId, tileIds, (def) => {
      delete def.solid
      def.tileProperties = { ...today.get(def.id)?.tileProperties }
    })
    return offer ? [offer] : []
  })
  if (offers.length === 0) return null
  return {
    left: () => JSON.stringify(offers.map((offer) => offer.left())),
    undo: () => {
      for (const offer of offers) offer.undo()
    },
  }
}
