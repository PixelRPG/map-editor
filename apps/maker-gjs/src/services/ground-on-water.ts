import { type Command, isSpriteRefSolid, type MapResource, picturesAt, terrainSpriteIds } from '@pixelrpg/engine'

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
    for (const { tileX, tileY } of command.footprint?.()?.tiles ?? []) {
      const found = groundOnWaterAt(map, tileX, tileY)
      if (!found || asked.has(found.key)) continue
      asked.add(found.key)
      this._ctx.say(found.ground)
      return
    }
  }
}

/** The ground that shows at a cell although water below it stops the hero. `null`: none, or something on top is a wall. */
function groundOnWaterAt(map: MapResource, x: number, y: number): { key: string; ground: GroundOnWater } | null {
  let found: ReturnType<typeof groundOnWaterAt> = null
  for (const { spriteSetId, spriteId, solid, plane } of picturesAt(map, x, y)) {
    if (plane === 'overlay') continue
    const data = map.getSpriteSetResource(spriteSetId)?.data
    const def = data?.sprites.find(({ id }) => id === spriteId)
    if (def?.tileProperties?.carries) return null
    if (isSpriteRefSolid(def, solid)) return def?.tileProperties?.swimmable ? found : null
    // Only a ground: nobody expects to stand on a flower that swims there.
    const terrain = data?.terrains?.find((one) => terrainSpriteIds(one).has(spriteId))
    if (!data || !terrain || found) continue
    const ids = terrainSpriteIds(terrain)
    const tileIds = data.sprites.filter((sprite) => ids.has(sprite.id) && !isSpriteRefSolid(sprite)).map(({ id }) => id)
    found = { key: JSON.stringify([spriteSetId, terrain.id]), ground: { spriteSetId, tileIds } }
  }
  return null
}
