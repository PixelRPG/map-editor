import { Component } from 'excalibur'
import type { FriendRecord } from '../format/save-record.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { TileCoord } from '../services/actor-tile.ts'

/** One tile of the way before a friend. */
export interface TrailTile extends TileCoord {
  /** On the way back into the line from where somebody led it: it goes there whatever its place. */
  readonly isBack?: true
}

/**
 * Somebody who came along with one of the heroes in this run.
 *
 * Runtime only: that there is a friend, and who, is in the `PlayerRecord`.
 * Whoever carries this blocks nobody, fights nobody and leaves its own way
 * alone, also after it said goodbye: until the next door it stands where it is.
 */
export class CompanionComponent extends Component {
  /** `false` after a goodbye. */
  public following = true
  /** How many go in front of it, behind the hero of {@link playerId}. */
  public place = 0
  /** The tiles to go, the next one first: where the hero went. The last {@link place} of them it leaves to the others. */
  public trail: TrailTile[] = []
  /**
   * The tile somebody else needs it on (`FriendFightSystem`), `null` = in the
   * line. It gets there straight, so whoever asks has seen that the way is free.
   */
  public post: TileCoord | null = null
  /** Between two tiles; the one it goes to is its `TileTransformComponent`. */
  public walking = false
  /** A scene put it where it is, so it waits there for the hero's next step. */
  public waits = false
  /** Without a step to take; its feet stop only after a moment, not between two tiles. */
  public idleMs = 0
  /** The tile it was last known on, to see where a scene leads it. */
  public lastTileX: number
  public lastTileY: number
  /**
   * How far below its centre it stands. A placed thing stands on its middle and
   * the hero on their feet: a friend becomes one of the hero's kind over its first tile.
   */
  public footOffsetY = 0

  constructor(
    /** Where it lives. */
    public home: FriendRecord,
    public readonly name: LocalizedText,
    /** What {@link footOffsetY} grows to. */
    public readonly fullFootOffsetY: number,
    at: TileCoord,
    /** Behind whose hero it goes; `null` on a device that looks on, which only draws where it is. */
    public playerId: string | null = null,
  ) {
    super()
    this.lastTileX = at.tileX
    this.lastTileY = at.tileY
  }
}
