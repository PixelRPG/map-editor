/**
 * A new kind is entered in these four places:
 * 1. `project-ops/kinds.ts` (name), the file of its concern beside it (shape, `create…`, `apply…`), {@link ProjectOp} below. What is
 *    in a record is checked in `project-ops/records.ts`, for who builds along and who plays along.
 * 2. `KINDS` and the `switch`es of `project-record.ts` or `project-values.ts`; else `OTHER_KINDS` in `wire-words.spec.ts`.
 * 3. `WORDS` in `wire-words.spec.ts`, with `PROJECT_SNAPSHOT_VERSION` and `LINE_VERSION`.
 * 4. If it counts at once in a run: `editsForRun` in `engine/project-of-run.ts`, `EDITS` in `play-line/game-words.ts`.
 *
 * Project-operation message kinds — reliable-channel messages that
 * mutate PROJECT-LEVEL data (the `entityLibrary` — characters + objects,
 * the `playerActorId`, sprite-sets, project metadata, and per-map
 * editor data) rather than scene/map runtime state. The
 * `__project/` prefix is the discriminator that keeps them OUT of the
 * command registry (they aren't `Command`s — they don't operate on a
 * `Scene`) and out of the session-protocol snapshot path.
 *
 * Why a separate channel rather than a `Command`:
 *   - `Command.apply(scene)` only gets a `Scene`; project metadata
 *     (entity library, sprite-sets) lives on the `GameProjectResource`,
 *     not the scene. Commands can't reach it.
 *   - Cast / library editing happens where there is NO live engine/scene
 *     at all. So the command/op-log path isn't even attached.
 * These ops therefore ride the always-present `PeerSession` op channel
 * and are applied directly to each peer's `GameProjectData` by the
 * maker's CollabSession ↔ ProjectStore wiring — see
 * `docs/concepts/collaboration-and-multiplayer.md`.
 *
 * Coarse-grained UPSERT semantics (rather than one op per editable
 * field) keep the surface small + the apply idempotent: an entity edit
 * re-sends the whole affected {@link EntityDefinition}; the receiver
 * replaces-by-id. `player.set` carries the new `playerActorId`, and
 * `more-heroes.set` who one further player is; a remove op carries just the id. The settings (name, systems, credits, sounds,
 * languages, look) travel as whole blocks, with the block as it was `before`,
 * and only what differs between the two is changed.
 *
 * Naming mirrors `session-protocol.ts`: `__`-prefixed, kinds use `.`
 * after the prefix segment (`__project/entity.upsert`). Any future
 * `__project/*` kind an older peer doesn't recognise is ignored, same
 * forward-compat contract as session-protocol.
 */

import { PROJECT_OP_PREFIX, SPRITESET_PIXELS_KIND } from './project-ops/kinds.ts'
import type {
  CreditsSetOp,
  GameSystemsSetOp,
  LanguagesSetOp,
  ProjectMetaUpdateOp,
  SkinPictureChunkOp,
  SoundsSetOp,
  StartupSetOp,
  TitleSetOp,
  UiSetOp,
} from './project-ops/game.ts'
import type { EntityRemoveOp, EntityUpsertOp, MoreHeroesSetOp, PlayerSetOp } from './project-ops/library.ts'
import type {
  FlagRemoveOp,
  FlagUpsertOp,
  ItemRemoveOp,
  ItemUpsertOp,
  RoutineRemoveOp,
  RoutineUpsertOp,
  TaskOrderOp,
  TaskRemoveOp,
  TaskUpsertOp,
} from './project-ops/lists.ts'
import type {
  MapCreateChunkOp,
  MapEditorDataOp,
  MapMoodSetOp,
  MapMusicSetOp,
  MapRemoveOp,
  MapRenameOp,
  MapSpriteSetsSetOp,
} from './project-ops/maps.ts'
import type {
  FilePartOp,
  FileWantedOp,
  SpriteSetAddChunkOp,
  SpriteSetMovesOp,
  SpriteSetPixelsOp,
  SpriteSetRemoveOp,
  SpriteSetUpdateOp,
} from './project-ops/sheets.ts'

export { OpChunkReassembler, SPRITESET_CHUNK_SIZE } from './project-ops/chunks.ts'
export * from './project-ops/game.ts'
export * from './project-ops/kinds.ts'
export * from './project-ops/library.ts'
export * from './project-ops/lists.ts'
export * from './project-ops/maps.ts'
export * from './project-ops/sheets.ts'

export type ProjectOp = (
  | TaskUpsertOp
  | TaskRemoveOp
  | TaskOrderOp
  | RoutineUpsertOp
  | RoutineRemoveOp
  | FlagUpsertOp
  | FlagRemoveOp
  | ItemUpsertOp
  | ItemRemoveOp
  | LanguagesSetOp
  | UiSetOp
  | SkinPictureChunkOp
  | FileWantedOp
  | FilePartOp
  | EntityUpsertOp
  | EntityRemoveOp
  | PlayerSetOp
  | MoreHeroesSetOp
  | ProjectMetaUpdateOp
  | GameSystemsSetOp
  | CreditsSetOp
  | SoundsSetOp
  | MapEditorDataOp
  | MapMusicSetOp
  | MapMoodSetOp
  | MapSpriteSetsSetOp
  | MapCreateChunkOp
  | MapRenameOp
  | MapRemoveOp
  | StartupSetOp
  | TitleSetOp
  | SpriteSetAddChunkOp
  | SpriteSetUpdateOp
  | SpriteSetRemoveOp
  | SpriteSetPixelsOp
  | SpriteSetMovesOp
) & {
  /**
   * How many project ops of the guest the host had taken in when it sent this
   * one, as `Operation.seen` for map edits. A guest says it for
   * `removedUnder` alone. An older app does not say it.
   */
  seen?: number
  /** Who made the edit, when the host only passes it on. An older app takes it for the host's. */
  by?: string
  /**
   * How many edits of the receiver the person in `by` had seen, when that is
   * fewer than the host had. Only then can it have crossed one of them.
   */
  knew?: number
  /**
   * The sender had seen what the other person wrote in this field, and wrote
   * over it. Whoever wrote it first is told. An older app does not say so.
   */
  over?: true
}

/**
 * Discriminator: is this raw op a project-level message that should be
 * routed AROUND both the command registry and the session-protocol
 * snapshot handler? Command/snapshot kinds return false.
 */
export function isProjectOp(rawOp: unknown): rawOp is ProjectOp {
  if (!rawOp || typeof rawOp !== 'object') return false
  const k = (rawOp as { kind?: unknown }).kind
  return typeof k === 'string' && k.startsWith(PROJECT_OP_PREFIX)
}

/** Whether somebody drew on a step of a picture that moves. It is in the file of the sheet, and not in its picture. */
export const isStepStroke = (op: ProjectOp): op is SpriteSetPixelsOp =>
  op.kind === SPRITESET_PIXELS_KIND && op.payload.step !== undefined
