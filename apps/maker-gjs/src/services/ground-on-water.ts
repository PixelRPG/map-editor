import {
  type Command,
  isSpriteRefSolid,
  type MapResource,
  type PictureAt,
  picturesAt,
  type SpriteSetData,
  terrainIndexOf,
  terrainSpriteIds,
} from '@pixelrpg/engine'

import { isPaint } from './first-steps.model.ts'

/** The tiles of a ground that lies on water and carries nobody. */
export interface GroundOnWater {
  readonly spriteSetId: string
  readonly tileIds: readonly number[]
}

export interface GroundOnWaterContext {
  /** The map on the screen. */
  map(mapId: string): MapResource | null
  /** Where the hero swims, water stops nobody. */
  canSwim(): boolean
  say(ground: GroundOnWater): void
}

/**
 * Says it in the moment when this person paints a path across a river: it looks
 * like a bridge, and the water under it still stops the hero. The answer makes
 * the tiles of that ground bridges, so it is asked once for a ground on a map.
 */
export class GroundOnWaterHint {
  private readonly _asked = new WeakMap<MapResource, Set<string>>()

  constructor(private readonly _ctx: GroundOnWaterContext) {}

  /** A command was applied; `origin` = by somebody else. */
  commandDone(mapId: string, command: Command, origin?: string): void {
    if (origin !== undefined || !isPaint(command) || this._ctx.canSwim()) return
    const map = this._ctx.map(mapId)
    if (!map) return
    const asked = this._asked.get(map) ?? new Set()
    this._asked.set(map, asked)
    // A fill asks about the same few tiles once per cell.
    const sheetOf = sheetsOf(map)
    for (const { tileX, tileY } of command.footprint?.()?.tiles ?? []) {
      const ground = groundOnWaterAt(map, sheetOf, tileX, tileY)
      if (!ground) continue
      const { spriteSetId, spriteId } = ground
      const { data, terrains } = sheetOf(spriteSetId)
      const terrain = terrains.get(spriteId)
      const key = JSON.stringify([spriteSetId, terrain?.id])
      if (!data || !terrain || asked.has(key)) continue
      asked.add(key)
      this._ctx.say({ spriteSetId, tileIds: bridgeTilesOf(data, terrain) })
      return
    }
  }
}

/** The tiles that become bridges when a ground does: a wall among them stays one. */
export function bridgeTilesOf({ sprites }: SpriteSetData, terrain: Parameters<typeof terrainSpriteIds>[0]): number[] {
  const ids = terrainSpriteIds(terrain)
  return sprites.filter((sprite) => ids.has(sprite.id) && !isSpriteRefSolid(sprite)).map(({ id }) => id)
}

/** What lies on water on these tiles and looks as if one could walk there: the names of the grounds, one for each tile. */
export function groundsOnWater(
  map: MapResource,
  tiles: readonly { readonly x: number; readonly y: number }[],
): string[] {
  const sheetOf = sheetsOf(map)
  return tiles.flatMap(({ x, y }) => {
    const ground = groundOnWaterAt(map, sheetOf, x, y)
    return ground ? (sheetOf(ground.spriteSetId).terrains.get(ground.spriteId)?.name ?? []) : []
  })
}

type Sprite = SpriteSetData['sprites'][number]

interface Sheet {
  readonly data: SpriteSetData | null
  readonly sprites: ReadonlyMap<number, Sprite>
  readonly terrains: ReturnType<typeof terrainIndexOf>
}

/** The sheets of `map`, each looked through once. */
function sheetsOf(map: MapResource): (spriteSetId: string) => Sheet {
  const known = new Map<string, Sheet>()
  return (spriteSetId) => {
    let sheet = known.get(spriteSetId)
    if (!sheet) {
      const data = map.getSpriteSetResource(spriteSetId)?.data ?? null
      sheet = {
        data,
        sprites: new Map(data?.sprites.map((sprite) => [sprite.id, sprite])),
        terrains: data ? terrainIndexOf(data) : new Map(),
      }
      known.set(spriteSetId, sheet)
    }
    return sheet
  }
}

/** The ground that shows at a cell although water below it stops the hero. `null`: none, or something on top is a wall. */
function groundOnWaterAt(map: MapResource, sheetOf: ReturnType<typeof sheetsOf>, x: number, y: number) {
  let ground: PictureAt | null = null
  for (const picture of picturesAt(map, x, y)) {
    if (picture.plane === 'overlay') continue
    const { sprites, terrains } = sheetOf(picture.spriteSetId)
    const def = sprites.get(picture.spriteId)
    if (def?.tileProperties?.carries) return null
    if (isSpriteRefSolid(def, picture.solid)) return def?.tileProperties?.swimmable ? ground : null
    // Only a ground: nobody expects to stand on a flower that swims there.
    if (terrains.has(picture.spriteId)) ground ??= picture
  }
  return null
}
