import type { Scene } from 'excalibur'
import type { FriendsWork } from '../services/friends-work.ts'

/**
 * Editor mutation primitive. Every state change the editor performs
 * (paint a tile, place an object, move a placement, edit a library
 * entry, …) is expressed as a `Command` and dispatched through
 * `Engine.executeCommand`. The command captures enough information
 * in its `payload` to:
 *
 * 1. **Apply** the mutation locally.
 * 2. **Revert** the mutation locally (for Undo).
 * 3. **Serialise** as an `Operation` for the friends in the session.
 *
 * See `docs/concepts/editor-architecture.md` and
 * `docs/concepts/collaboration-and-multiplayer.md`.
 *
 * Stable-IDs rule: every payload references stable identifiers
 * (`LayerData.id`, `ObjectPlacement.id`, tile coords, …) — **never**
 * Excalibur runtime entity ids. The command must survive scene
 * reload, save/load, and the way to a friend.
 */
export interface Command<P = unknown> {
  /**
   * Discriminator + serialisation key. Used by the
   * {@link CommandRegistry} to re-construct the right concrete
   * command class from a deserialised `Operation`.
   */
  readonly kind: string

  /** User-facing description shown in the Undo/Redo menus / status bar. */
  readonly label: string

  /**
   * Payload — pure data, fully serialisable. Carries enough state
   * for both `apply` and `revert`, including any captured
   * "previous value" needed to undo.
   */
  readonly payload: P

  /** Mutate the scene to match the post-state described by `payload`. */
  apply(scene: Scene): void

  /** Reverse the mutation — take back what is still there of it. */
  revert(scene: Scene): void

  /**
   * Do it again after an undo, where that differs from doing it for the first
   * time: what somebody changed in between stays theirs. Absent = {@link apply}.
   */
  reapply?(scene: Scene): void

  /**
   * Where on the map this command's mutation landed, for UI that wants
   * to point at it — today the receive-side "the AI painted here" flash
   * (`services/peer-edit-flash.ts`).
   *
   * Optional, and `null` is a legitimate answer: a command that changes
   * no tiles (renaming a layer, reordering planes) has nothing to point
   * at, and a decoder that cannot resolve its own target returns `null`
   * rather than guessing. Knowing the footprint belongs to the command,
   * not to a `switch` on `kind` in the UI — that switch would silently
   * go stale the first time a command is added.
   */
  footprint?(): CommandFootprint | null
}

/**
 * The tiles one command touched, on one layer. Tile coordinates (not
 * world ones) because that is what every payload already carries: the
 * renderer resolves the layer's plane tilemap and does the geometry.
 */
export interface CommandFootprint {
  readonly layerId: string
  readonly tiles: ReadonlyArray<{ tileX: number; tileY: number }>
}

/** Which of the three things a step does with its command. */
export type CommandDirection = 'apply' | 'revert' | 'redo'

/** The one place that knows which method a direction stands for. */
export function runCommand(command: Command, direction: CommandDirection, scene: Scene): void {
  if (direction === 'revert') command.revert(scene)
  else if (direction === 'redo' && command.reapply) command.reapply(scene)
  else command.apply(scene)
}

/**
 * Wire-format envelope around a command. Carries the discriminator
 * + payload + the host-assigned sequence number used by the future
 * collab op-log. For local-only solo editing, `peerId === 'self'`
 * and `seq` is locally monotonic.
 *
 * `direction` is the apply/revert discriminator used by the
 * undo/redo replication path:
 *   - `'apply'` (default when missing) — receiver runs `command.apply`.
 *     Emitted by initial command execution.
 *   - `'revert'` — receiver runs `command.revert`. Emitted by undo.
 *   - `'redo'` — receiver runs `command.reapply`. Emitted by redo.
 *
 * Older peers (pre-direction-field) sent operations without the
 * field; receivers default to `'apply'` so existing wire traffic
 * continues to work unchanged.
 *
 * `origin` is attribution-only: the actor that INITIATED the
 * mutation when it differs from the sending peer's human user —
 * today that's the in-process AI collaborator
 * (`ASSISTANT_PEER_ID`) driving the host's engine via Control/MCP.
 * It deliberately does NOT replace `peerId`: sequence counters,
 * echo suppression and the snapshot `opWatermark` all key on
 * `(peerId, seq)` — the transport/session identity — and an op the
 * AI initiates is still sent (and deduped) as the hosting peer's
 * op. Absent = initiated by `peerId`'s own user (also what older
 * peers without the field send).
 */
export interface Operation<K extends string = string, P = unknown> {
  readonly kind: K
  readonly payload: P
  // `(peerId, seq)` is the op-log's dedupe/echo-suppression + snapshot
  // watermark key — `readonly` so a relay/forward path can't rewrite the
  // identity of an already-stamped op (mirrors Command's readonly payload).
  readonly peerId: string
  readonly seq: number
  /**
   * Correlation id of the local op this envelope echoes — set by the
   * originating peer so its own broadcast is recognised and suppressed
   * when it loops back through the transport. Absent on ops minted purely
   * for remote application.
   */
  localId?: string
  direction?: CommandDirection
  origin?: string
  /**
   * The map the command edited. A command acts on the open scene and maps
   * share layer ids, so without this a peer standing on another map would
   * apply — and save — the edit there. Absent = sent by an older peer.
   */
  mapId?: string
  /**
   * How many ops of the other side the sender had applied when it made this
   * one. The host's tells the guest which of its own edits crossed this op on
   * the way, so both end up with the host's order. The guest's only serves
   * `removedUnderOnMap`; an older guest does not say it.
   */
  seen?: number
  /** As in `ProjectOp`. */
  by?: string
  /** As in `ProjectOp`. */
  knew?: number
  /** As in `ProjectOp`: the sender knowingly wrote over words of the other person. */
  over?: true
  /** Name of a tile edit, the same when it is undone and done again. See `services/tile-history.ts`. */
  edit?: string
  /** Undo or redo of a new size that is older than the receiver's copy of the map: its number among the host's edits. */
  old?: number
  /** Edits of the sender, by map, that nobody can undo or do again any more. Travels along with the next op. */
  settled?: Readonly<Record<string, readonly string[]>>
}

/**
 * Factory map keyed by `Command.kind`. The Engine wires up a default
 * registry containing the built-in commands; consumers can register
 * project-specific commands later (e.g. custom scripted mutations).
 */
export type CommandFactory<P> = (payload: P) => Command<P>
export type CommandRegistry = Record<string, CommandFactory<unknown>>

/** A step that was taken back or done again. */
export interface HistoryStep {
  readonly command: Command
  /** `false` when nothing on the map was as the step had left it. */
  readonly changed: boolean
  /** Set when the step left everything as it is, because a friend has worked on it since. */
  readonly kept?: FriendsWork
}
