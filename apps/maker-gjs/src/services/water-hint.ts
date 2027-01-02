import type { Command, TileProperties } from '@pixelrpg/engine'
import type { CoachStore } from '@pixelrpg/gjs'
import { isPaint } from './first-steps.model.ts'

/** The game system that lets the hero into the water. */
export const SWIMMING = 'swimming'

export interface WaterHintContext {
  /** What the tile that shows there says about itself. */
  tile(mapId: string, tileX: number, tileY: number): TileProperties | undefined
  canSwim(): boolean
  say(canSwim: boolean): void
}

/**
 * Says what the hero can do in water, when this person paints the first of it.
 * Once per person and answer: somebody who read that water is a wall still has
 * to learn that it is none in another game. Water that is a wall in any case
 * (its author said so) is not spoken of, there is no switch for it.
 */
export class WaterHint {
  constructor(
    private readonly store: Pick<CoachStore, 'isSeen' | 'markSeen'>,
    private readonly ctx: WaterHintContext,
  ) {}

  /** A command was applied; `origin` = by somebody else. */
  commandDone(mapId: string, command: Command, origin?: string): void {
    if (origin !== undefined || !isPaint(command)) return
    const canSwim = this.ctx.canSwim()
    const id = canSwim ? 'water-swim' : 'water-wall'
    if (this.store.isSeen(id)) return
    const isWater = (command.footprint?.()?.tiles ?? []).some(
      ({ tileX, tileY }) => this.ctx.tile(mapId, tileX, tileY)?.swimmable === true,
    )
    if (!isWater) return
    this.store.markSeen(id)
    this.ctx.say(canSwim)
  }
}
