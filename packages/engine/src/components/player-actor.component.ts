import { type Animation, Component } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import type { SunkAnimation } from '../services/sunk-animation.ts'
import type { CharacterAnimationRole, Facing } from '../types/data/index.ts'

/** The hero's pictures cut for one depth; made the first time the hero stands that deep. */
export interface SunkPictures {
  readonly sunkPx: number
  readonly byRole: Partial<Record<CharacterAnimationRole, SunkAnimation>>
}

/**
 * Runtime-only state attached to the player {@link Actor}.
 *
 * Holds the role-indexed animation map (resolved either from the
 * configured player {@link CharacterDefinition} or from the
 * procedural placeholder), the current facing, movement speed in
 * pixels-per-second, and the currently-applied role so the
 * controller can diff against it before swapping graphics each
 * frame (avoids restarting Animations on every tick).
 *
 * Pure runtime data — never serialised. {@link PlayerSystem} owns
 * the lifetime.
 */
export class PlayerActorComponent extends Component {
  /** How deep the picture shown now is sunk: `GroundEffectComponent.sunkPx` as of the last swap. */
  public currentSunkPx = 0
  public sunkPictures: SunkPictures | null = null
  /**
   * The hero arrived in something solid: a door or the start leads into a wall
   * or into water. Nothing blocks them until they stand free, else the walls
   * push them to and fro.
   */
  public isInWall = true
  /** Where the feet arrived, until it was looked whether there is room for them. */
  public arrivedAt: { readonly x: number; readonly y: number } | null = null

  constructor(
    public animationsByRole: Partial<Record<CharacterAnimationRole, Animation>>,
    public facing: Facing,
    public speedPxPerSec: number,
    public currentRole: CharacterAnimationRole,
    /** Px from the actor's centre down to its foot collider's centre (`services/actor-tile.ts`). */
    public footOffsetY: number = 0,
  ) {
    super()
  }
}

/**
 * On every hero: whose they are. `services/heroes.ts` finds the one that is meant.
 *
 * `playerId` is the key of the player's half of the save record
 * (`GameSaveRecord.players`), so it also names the bag, the purse and the gear.
 */
export class PlayerComponent extends Component {
  constructor(public readonly playerId: string = LOCAL_PLAYER_ID) {
    super()
  }
}
