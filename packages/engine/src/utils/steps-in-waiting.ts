import type { Entity } from 'excalibur'
import type { TileCoord } from '../services/actor-tile.ts'

/** A step somebody made onto or off a thing while a list held the game up. */
export interface WaitingStep extends TileCoord {
  readonly entity: Entity
  readonly on: 'walk-onto' | 'walk-off'
  readonly playerId: string
  /** They did not go there, somebody else made room for themselves. */
  readonly isPushed: boolean
}

/**
 * The steps of all heroes since a list holds the game up, kept to where each of
 * them was then and where they are now. Whatever they only passed on the way, led
 * by a scene, is not theirs, so there is never more than one step of a hero on a thing.
 */
export class StepsInWaiting {
  private steps: WaitingStep[] = []
  /** Where each hero was when the list began, by player. Only of those who left it. */
  private readonly from = new Map<string, TileCoord>()

  /** `playerId` is off `tile`; whether what is held down there may come up later. */
  leave(playerId: string, tile: TileCoord): boolean {
    const from = this.from.get(playerId)
    if (!from) this.from.set(playerId, tile)
    this.drop((step) => step.playerId === playerId && step.on === 'walk-onto')
    return !from || isSame(from, tile)
  }

  /** `playerId` is on `tile`; whether it is another one than when the list began. */
  enter(playerId: string, tile: TileCoord): boolean {
    const from = this.from.get(playerId)
    if (!from || !isSame(from, tile)) return true
    this.drop((step) => step.playerId === playerId && isSame(step, tile))
    return false
  }

  add(step: WaitingStep): void {
    this.drop(({ entity, playerId }) => entity === step.entity && playerId === step.playerId)
    this.steps.push(step)
  }

  /** The first of them that `is`, which waits no more. */
  take(is: (step: WaitingStep) => boolean = () => true): WaitingStep | null {
    const at = this.steps.findIndex(is)
    return at < 0 ? null : this.steps.splice(at, 1)[0]
  }

  /** No list holds the game up any more: what is made from here on is a step like any other. */
  settle(): void {
    this.from.clear()
  }

  clear(): void {
    this.steps = []
    this.from.clear()
  }

  private drop(is: (step: WaitingStep) => boolean): void {
    this.steps = this.steps.filter((step) => !is(step))
  }
}

const isSame = (a: TileCoord, b: TileCoord): boolean => a.tileX === b.tileX && a.tileY === b.tileY
