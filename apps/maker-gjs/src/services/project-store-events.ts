import {
  CREDITS_SET_KIND,
  type ENTITY_REMOVE_KIND,
  type ENTITY_UPSERT_KIND,
  FLAG_REMOVE_KIND,
  FLAG_UPSERT_KIND,
  GAME_SYSTEMS_SET_KIND,
  ITEM_REMOVE_KIND,
  ITEM_UPSERT_KIND,
  LANGUAGES_SET_KIND,
  type MORE_HEROES_SET_KIND,
  type PLAYER_SET_KIND,
  PROJECT_META_UPDATE_KIND,
  type RecordOp,
  ROUTINE_REMOVE_KIND,
  ROUTINE_UPSERT_KIND,
  SOUNDS_SET_KIND,
  TASK_ORDER_KIND,
  TASK_REMOVE_KIND,
  TASK_UPSERT_KIND,
  type UI_SET_KIND,
  type UiSetPayload,
} from '@pixelrpg/engine'

import type { LoadedProject } from './project-loader.ts'

/**
 * The outward contract of `ProjectStore`: what it tells its lenses and
 * its host window happened. Kept beside the store rather than inside it
 * because every consumer (`CastController`, `ObjectsController`,
 * `TilesController`, `GameController`, `ApplicationWindow`) imports
 * these names without needing the store's implementation.
 */

/**
 * Which local surface initiated an entity-library mutation. Lenses use
 * it to skip re-hydrating themselves for edits they originated (their
 * view already reflects the change optimistically) while every OTHER
 * lens refreshes. `'remote'` (an inbound peer op) refreshes everyone.
 */
export type EntityLibraryChangeSource = 'cast' | 'objects' | 'game' | 'remote'

/**
 * User-facing notification from the store. The store is UI-free (it also
 * runs in the node test bundle, where GJS's `gettext` builtin does not
 * exist), so it emits semantic notices and the window translates +
 * toasts them — the same pattern `SessionService` uses for its toasts.
 */
export type ProjectStoreNotice =
  | { kind: 'image-copy-failed' }
  | { kind: 'sound-copy-failed' }
  /** Files of a shared game that did not get here: too large, or not what they say they are. */
  | { kind: 'files-left-out'; names: string[] }
  | { kind: 'sprite-set-save-failed' }
  /** An Undo left `count` tiles alone, because a friend had changed them; `isAll`: there was nothing else to take back. */
  | { kind: 'tiles-kept'; count: number; isAll: boolean }
  /**
   * The other person wrote over what was just chosen here; both strings empty
   * where it is no text. `takeMine` puts the words back.
   */
  | { kind: 'overruled'; words: string; theirs: string; takeMine?: () => void }
  /** The other person removed what was just changed here; `words`: the texts written in it. */
  | { kind: 'removed-under'; name: string; words: string }
  | ProjectSaveNotice
  /** `tilesetId`: one can paint with it. */
  | { kind: 'sprite-set-imported'; name: string; tilesetId: string | null }
  /** The friend deleted a sheet nothing is drawn with. Said while it is still here. */
  | { kind: 'sheet-deleted'; name: string; spriteSetId: string }
  /** The friend deleted a sheet that something here is drawn with: it stays. */
  | { kind: 'sheet-kept'; name: string }
  /** A friend deleted a step of a picture that moves while somebody here drew on it. */
  | { kind: 'step-gone' }
  /** A sheet deleted here came back, because the friend had just used it. */
  | { kind: 'sheet-back'; name: string }
  | { kind: 'map-save-failed' }
  /** An Undo or Redo would bring or take a map, and friends play the game. */
  | { kind: 'maps-wait' }
  /** What these can do only a newer maker knows. Nothing of it is lost. */
  | { kind: 'of-newer-maker'; names: string[] }

/** What is not in the project's file: all that changed since the last write, or one thing the format refuses. */
export type ProjectSaveNotice =
  | { kind: 'project-save-failed' }
  | { kind: 'entity-save-failed'; entityId: string; name: string }

/** Typed event map for `ProjectStore.on`. */
export interface ProjectStoreEvents {
  /** A user-facing notice — the host translates + shows it as a toast. */
  notice: ProjectStoreNotice
  /** The active project was swapped (or cleared with `null`). */
  'project-changed': LoadedProject | null
  /** `entityLibrary` / `playerActorId` changed (local mutation or inbound peer op). */
  'entity-library-changed': { source: EntityLibraryChangeSource }
  /**
   * The sprite-set list or a set's descriptor changed (import / delete /
   * rename / reorder / inbound peer add, remove or update). `spriteSetId`
   * names the affected set when the change is per-set; absent for
   * list-order changes.
   */
  'sprite-sets-changed': { spriteSetId?: string }
  /**
   * Somebody drew on a picture of a sheet: the same sheet with the same
   * pictures, and one of them looks different. Its own event, because it comes
   * with every stroke, and nobody has to put anything down for it.
   */
  'picture-changed': { spriteSetId: string }
  /** Somebody drew on these pictures, and the file of the sheet is still as it was. */
  'picture-changing': { spriteSetId: string; spriteIds: readonly number[] }
  /**
   * A sprite-set descriptor's tile properties changed — a local Solid /
   * Surface edit or an inbound peer descriptor update — so the host can
   * refresh live engine collision when a scene is open.
   */
  'tile-properties-changed': { spriteSetId: string }
  /**
   * A sprite set's terrain brushes changed — one defined, renamed or
   * removed in the Library, or an inbound peer descriptor carrying a
   * different `terrains` — so an open scene can re-read the Ground row.
   *
   * Its own event rather than a second meaning for
   * `tile-properties-changed`: a wall edit never changes a chip and a
   * new brush never changes a collider, and a listener that had to tell
   * the two apart would have to diff the descriptor to do it.
   */
  'terrains-changed': { spriteSetId: string }
  /**
   * An inbound `__project/meta.update` landed on the project data
   * (name / author / version / description / `defaultTileSize`).
   */
  'project-meta-changed': undefined
  /**
   * The project's enabled game systems changed — a local switch flip or
   * an inbound `__project/systems.set`. Every surface that renders
   * components (Cast, Objects) re-hydrates with the new effective
   * registry; the Game rules page re-renders its rows.
   */
  'game-systems-changed': undefined
  /** The project's credits list changed — a local edit or an inbound `__project/credits.set`. */
  'credits-changed': undefined
  /** The project's sound bank changed — a local edit or an inbound `__project/sounds.set`. */
  'sounds-changed': undefined
  /** The project's flags changed — a local edit or an inbound `__project/flag.upsert` / `flag.remove`. */
  'flags-changed': undefined
  /** The project's items changed — a local edit or an inbound `__project/item.upsert` / `item.remove`. */
  'items-changed': undefined
  /** The project's routines changed — a local edit or an inbound `__project/routine.upsert` / `routine.remove`. */
  'routines-changed': undefined
  /** What there is to do changed: a local edit or an inbound `__project/task.upsert` / `task.remove`. */
  'tasks-changed': undefined
  /** The project's authored-text languages changed — a local edit or an inbound `__project/languages.set`. */
  'languages-changed': undefined
  /** One section of the project's `ui` changed, by a local edit or an inbound `__project/ui.set`. */
  'ui-changed': UiSetPayload
  /**
   * An inbound `__project/map.editor-data` patched a map's `editorData`
   * (today: atlas card position). The host — the owner of map-file IO —
   * persists that map + refreshes the atlas.
   */
  'map-editor-data-changed': { mapId: string }
  /** A map that is not on screen here was edited, by a peer or from a page; the change is in its data and has to be saved. */
  'closed-map-edited': { mapId: string }
  /** What stands on the maps, or what it is called there, is another now: here or by a peer, on the open map or not. */
  'things-changed': undefined
  /** A map's music was set or cleared (local pick or a peer's op). */
  'map-music-changed': { mapId: string }
  /** A map's mood was set or cleared (local pick or a peer's op). */
  'map-mood-changed': { mapId: string }
  /** A map draws from another list of sheets (local or a peer's op). Said before anything is painted with a new one. */
  'map-sheets-changed': { mapId: string }
  /**
   * The project's map LIST changed — a map was created, duplicated,
   * renamed or deleted, locally or by a peer — or the map the game
   * starts on moved. `added` names a map whose file the host still has
   * to load into the live resource; `removed` one it must drop. The
   * host rebuilds the atlas world from the resource either way.
   * `byPeer` when the other person in a session deleted or sent it, `isBack` when
   * a map they sent had been deleted.
   */
  'maps-changed': {
    added?: string
    removed?: string
    byPeer?: boolean
    isBack?: boolean
    renamed?: string
    startupChanged?: boolean
  }
}

/**
 * All that `ProjectStore.refOptions` is made from. Whoever keeps such a list
 * goes through `ProjectStore.onChoicesChanged`, so none of them is forgotten.
 */
export const CHOICE_EVENTS = [
  'project-changed',
  'entity-library-changed',
  'things-changed',
  'maps-changed',
  'sprite-sets-changed',
  'game-systems-changed',
  'languages-changed',
  'flags-changed',
  'items-changed',
  'routines-changed',
  'sounds-changed',
] as const satisfies readonly (keyof ProjectStoreEvents)[]

/** The events of project edits that say no more than that something changed. */
type PlainEvent = {
  [K in keyof ProjectStoreEvents]: undefined extends ProjectStoreEvents[K] ? K : never
}[keyof ProjectStoreEvents]

type PlainRecordOp = Exclude<
  RecordOp['kind'],
  | typeof UI_SET_KIND
  | typeof ENTITY_UPSERT_KIND
  | typeof ENTITY_REMOVE_KIND
  | typeof PLAYER_SET_KIND
  | typeof MORE_HEROES_SET_KIND
>

/** What the store says after an edit of a peer. Things and the window look say more, see `ProjectStore`. */
export const RECORD_EVENTS: Readonly<Record<PlainRecordOp, PlainEvent>> = {
  [PROJECT_META_UPDATE_KIND]: 'project-meta-changed',
  [GAME_SYSTEMS_SET_KIND]: 'game-systems-changed',
  [CREDITS_SET_KIND]: 'credits-changed',
  [SOUNDS_SET_KIND]: 'sounds-changed',
  [LANGUAGES_SET_KIND]: 'languages-changed',
  [FLAG_UPSERT_KIND]: 'flags-changed',
  [FLAG_REMOVE_KIND]: 'flags-changed',
  [ITEM_UPSERT_KIND]: 'items-changed',
  [ITEM_REMOVE_KIND]: 'items-changed',
  [ROUTINE_UPSERT_KIND]: 'routines-changed',
  [ROUTINE_REMOVE_KIND]: 'routines-changed',
  [TASK_UPSERT_KIND]: 'tasks-changed',
  [TASK_REMOVE_KIND]: 'tasks-changed',
  [TASK_ORDER_KIND]: 'tasks-changed',
}
