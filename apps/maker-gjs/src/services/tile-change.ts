import type { SpriteSetData } from '@pixelrpg/engine'
import { isSpriteRefSolid } from '@pixelrpg/engine'
import type { UndoOffer } from './undo-toasts.ts'

type Tile = SpriteSetData['sprites'][number]

/** What somebody did to tiles, with the way back. */
export interface TileChange extends UndoOffer {
  /** How many of them block or carry the hero in another way now. */
  readonly count: number
}

/** One thing said of a tile that a change made another one. */
interface Fact {
  /** In `tileProperties`, or beside it. */
  readonly isProperty: boolean
  readonly key: string
  readonly was: unknown
  readonly is: unknown
}

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const factsOf = ({ solid, colliders, tileProperties }: Tile): Omit<Fact, 'is'>[] => [
  { isProperty: false, key: 'solid', was: solid },
  { isProperty: false, key: 'colliders', was: colliders },
  ...Object.entries(tileProperties ?? {}).map(([key, was]) => ({ isProperty: true, key, was })),
]

const read = (tile: Tile, { isProperty, key }: Pick<Fact, 'isProperty' | 'key'>): unknown =>
  ((isProperty ? tile.tileProperties : tile) as Record<string, unknown> | undefined)?.[key]

/** What makes `after` another tile than `before`, as far as it blocks, carries or is made of something. */
export function changedFacts(before: Tile, after: Tile): Fact[] {
  const known = factsOf(before)
  const added = factsOf(after)
    .filter(({ isProperty, key }) => !known.some((fact) => fact.isProperty === isProperty && fact.key === key))
    .map((fact) => ({ ...fact, was: undefined }))
  return [...known, ...added]
    .map((fact) => ({ ...fact, is: read(after, fact) }))
    .filter(({ was, is }) => !isSame(was, is))
}

/** Whether the tile still reads as the change left it. */
export function isAsLeft(tile: Tile, facts: readonly Fact[]): boolean {
  return facts.every((fact) => isSame(read(tile, fact), fact.is))
}

/** Take the change back on `tile`, in place, and nothing else that was said of it. */
export function takeBack(tile: Tile, facts: readonly Fact[]): void {
  const properties: Record<string, unknown> = { ...tile.tileProperties }
  for (const { isProperty, key, was } of facts) {
    const place = isProperty ? properties : (tile as unknown as Record<string, unknown>)
    if (was === undefined) delete place[key]
    else place[key] = was
  }
  if (Object.keys(properties).length > 0) tile.tileProperties = properties
  else delete tile.tileProperties
}

/** Whether the hero meets another tile now. One nobody had said anything of was free already. */
export function blocksOtherwise(before: Tile, after: Tile): boolean {
  const met = (tile: Tile) => {
    const { carries, swimmable } = tile.tileProperties ?? {}
    const solid = isSpriteRefSolid(tile)
    return [solid, solid ? (tile.colliders ?? []) : [], !!carries, solid && !!swimmable]
  }
  return !isSame(met(before), met(after))
}
