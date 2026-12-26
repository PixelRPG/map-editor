import {
  DEFAULT_LAYER_PLANE,
  type EngineEvent,
  type EngineEventMap,
  isSpriteRefSolid,
  LAYER_PLANES,
  type MapData,
} from '@pixelrpg/engine'

import { type FindStarter, oldBridges } from './old-bridges.ts'
import type { ProjectStore } from './project-store.ts'

type Blocked = EngineEventMap[EngineEvent.WAY_BLOCKED]

export interface BridgeNoticeHost {
  readonly store: Pick<ProjectStore, 'resource' | 'mapDatas'>
  readonly starterOf: FindStarter
  /** Say it, with the way to "Fix". Stairs, ladders and open doors are no bridge to a child. */
  say(isBridge: boolean): void
}

/**
 * Tells an author who tries the game why the hero stops before a bridge: the
 * game is older than the bridges of its sheet. Once in a run, and only for what
 * "Fix" does open ({@link oldBridges}); a wall somebody made is meant.
 */
export class BridgeNotice {
  private _isSaid = false

  constructor(private readonly _host: BridgeNoticeHost) {}

  runBegan(): void {
    this._isSaid = false
  }

  blocked({ mapId, tiles }: Blocked): void {
    if (this._isSaid) return
    const { store, starterOf } = this._host
    const maps = store.mapDatas()
    const map = maps.find(({ id }) => id === mapId)
    const sets = store.resource?.spriteSets
    if (!map || !sets) return
    const old = new Map(oldBridges(sets, maps, starterOf).map(({ spriteSetId, tileIds }) => [spriteSetId, tileIds]))
    if (old.size === 0) return
    const spriteOf = (setId: string, id: number) => sets.get(setId)?.data?.sprites.find((sprite) => sprite.id === id)
    for (const { tileX, tileY } of tiles) {
      const pictures = picturesAt(map, tileX, tileY)
      const isWall = ({ spriteSetId, spriteId, solid }: Picture) =>
        isSpriteRefSolid(spriteOf(spriteSetId, spriteId), solid)
      const at = pictures.findLastIndex(({ spriteSetId, spriteId }) => old.get(spriteSetId)?.includes(spriteId))
      const bridge = pictures[at]
      // A wall painted above it stays one, and so does a tile that was made one by itself.
      if (!bridge || bridge.solid || !isWall(bridge) || pictures.slice(at + 1).some(isWall)) continue
      this._isSaid = true
      this._host.say(spriteOf(bridge.spriteSetId, bridge.spriteId)?.tags?.includes('pier') === true)
      return
    }
  }
}

type Picture = NonNullable<MapData['layers'][number]['sprites']>[number]

/** What is painted there, the lowest first, without what hangs over the hero. */
function picturesAt({ layers }: MapData, x: number, y: number): Picture[] {
  return LAYER_PLANES.filter((plane) => plane !== 'overlay').flatMap((plane) =>
    layers
      .filter((layer) => (layer.plane ?? DEFAULT_LAYER_PLANE) === plane)
      .flatMap(({ sprites = [] }) => sprites.filter((sprite) => sprite.x === x && sprite.y === y)),
  )
}
