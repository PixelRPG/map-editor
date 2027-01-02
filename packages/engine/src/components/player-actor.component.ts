import { type Animation, Component } from 'excalibur'
import { LOCAL_PLAYER_ID } from '../format/save-record.ts'
import type { SunkAnimation } from '../services/sunk-animation.ts'
import type { CharacterAnimationRole, EntityDefinition, Facing, SheetPoints } from '../types/data/index.ts'

/** No foot collider is wider, however wide the picture. */
export const FOOT_COLLIDER_MAX_WIDTH = 12

/** The hero's pictures cut for one depth; made the first time the hero stands that deep. */
export interface SunkPictures {
  readonly sunkPx: number
  readonly of: Map<Animation, SunkAnimation>
}

/** The hero's pictures with a thing over the head. */
export interface CarryPictures {
  /** Only what the sheet has; for the rest the hero looks as without a thing. */
  readonly byRole: Partial<Record<CharacterAnimationRole, Animation>>
  /** Roles of the walk with one and the same picture in every step. */
  readonly still: ReadonlySet<CharacterAnimationRole>
}

/**
 * Runtime-only state attached to each hero's {@link Actor}.
 *
 * Holds the role-indexed animation map (resolved either from the
 * configured player {@link CharacterDefinition} or from the
 * procedural placeholder), the current facing, movement speed in
 * pixels-per-second, and the currently-applied role so the
 * controller can diff against it before swapping graphics each
 * frame (avoids restarting Animations on every tick). Beside them what was
 * last announced about the hero, so that it is said once.
 *
 * Pure runtime data — never serialised. {@link PlayerSystem} owns
 * the lifetime.
 */
export class PlayerActorComponent extends Component {
  /** The picture shown now, before any water cut it. */
  public currentWhole: Animation | null = null
  /** The hands are at a thing over the head. `CarriedLookSystem` says so. */
  public hasArmsUp = false
  public carrying: CarryPictures = { byRole: {}, still: new Set() }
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
  /** Half as wide as the foot collider, in px. */
  public footHalfX = FOOT_COLLIDER_MAX_WIDTH / 2
  /** The tile last announced with `PLAYER_TILE_CHANGED`; `null` before the first. */
  public lastTileX: number | null = null
  public lastTileY: number | null = null
  /** The direction last announced with `PLAYER_FACING_CHANGED`. */
  public lastFacing: Facing | null = null
  /** Edge-trigger for the action button — true while it is held down, locked or not. */
  public actionWasHeld = false
  /** The same for the attack button, by which things are lifted and put down (`CarrySystem`). */
  public otherWasHeld = false
  /** The tiles last announced with `WAY_BLOCKED`, while the hero is still held against them. */
  public heldAt: string | null = null

  /** The sheet the hero looks like; `null` for the figure of a game without one. */
  public sheetId: string | null = null
  /** What somebody put right on that sheet about where its hand and head are. */
  public points: SheetPoints | null = null

  /** The entry of the library they were built from, and what was built: a run may have another one by now. */
  public madeOf: {
    readonly definition: EntityDefinition
    /** The components of it that the rules of the game had something for. */
    readonly types: ReadonlySet<string>
    readonly parts: readonly Component[]
  } | null = null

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
