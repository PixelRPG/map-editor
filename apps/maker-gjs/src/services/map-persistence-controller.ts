import type { MapEditorData, MapResource } from '@pixelrpg/engine'

import { withAtlasPosition } from './map-editor-data.ts'
import { DEFAULT_PROJECT_STORE_IO, type ProjectStoreIo, writeMapData } from './project-store-persistence.ts'

/**
 * How long an edit waits for the ones after it. A stroke or a burst of
 * peer edits becomes one write, and a crash costs at most this much work.
 */
const SAVE_DELAY_MS = 1000

/** What a failed write kept from the disk. The host words it: the Node test build has no `gettext`. */
export type UnsavedPart = 'edits' | 'atlas-position'

/**
 * What the controller needs from its host (the {@link ApplicationWindow}),
 * injected as accessors so it always reads the window's live state and
 * stays unit-constructible without a real window.
 */
export interface MapPersistenceHost {
  /** Resolve a loaded map's resource by id, or `null` when not loaded. */
  getMapResource(mapId: string): MapResource | null
  /**
   * Bring the tiles painted on the canvas into the map's data. Everything
   * else a command changes is written there directly; tiles live in the
   * canvas' own per-cell record until somebody asks for them.
   */
  collectPaintedTiles(mapId: string): void
  /** The file of the open project; nothing outside its folder is written. */
  projectPath(): string
  /** Whether a stroke is being drawn that could still be taken back. */
  isStroking(): boolean
  /** Tell the person that a write failed (a toast). */
  showSaveFailed(part: UnsavedPart, mapId: string): void
  /**
   * Broadcast a map's editor-data change to peers in a live session — the
   * `__project/map.editor-data` project-op. No-op when editing solo. The
   * op plumbing stays with the host (collab is its concern); the
   * controller only signals what changed.
   */
  sendMapEditorDataChange(mapId: string, editorData: MapEditorData): void
}

/**
 * Owns the maker's map-file persistence: every edit made on a map reaches
 * its source JSON through here without the person doing anything, plus the
 * editor-data (atlas position) writes that ride alongside.
 *
 * An edit is announced with {@link markEdited} and written after
 * {@link SAVE_DELAY_MS}; {@link flush} writes at once and is what every
 * way out of a map calls. Only announced maps are ever written, so looking
 * at a map or test-running it leaves its file alone.
 *
 * A failed write toasts, and the map stays pending: the next edit or
 * flush tries again.
 */
export class MapPersistenceController {
  private readonly _pending = new Set<string>()
  private _timer: ReturnType<typeof setTimeout> | null = null
  /** The last write failed and the person knows — do not repeat the toast every second. */
  private _failureShown = false

  constructor(
    private readonly host: MapPersistenceHost,
    private readonly io: Pick<ProjectStoreIo, 'writeText' | 'pathInFolder'> = DEFAULT_PROJECT_STORE_IO,
    private readonly delayMs = SAVE_DELAY_MS,
  ) {}

  /**
   * A map was edited, by whomever and whichever way. The delay runs from
   * the FIRST unsaved edit and is not restarted by later ones, so somebody
   * painting without a pause is still saved while they do.
   */
  markEdited(mapId: string): void {
    this._pending.add(mapId)
    this._timer ??= setTimeout(() => {
      this._timer = null
      // Mid-stroke the canvas shows tiles no command stands for yet.
      if (this.host.isStroking()) this.markEdited(mapId)
      else this.flush()
    }, this.delayMs)
  }

  /** A map with edits that are not in its file, or `null`. After {@link flush}: one the disk refused. */
  get unsaved(): string | null {
    return [...this._pending][0] ?? null
  }

  /** {@link flush}, and the map that could not be written, or `null`. */
  flushed(): string | null {
    this.flush()
    return this.unsaved
  }

  /** Another project is open now: what the disk refused went with the old one, whose map ids may come back in this one. */
  forget(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    this._pending.clear()
    this._failureShown = false
  }

  /** Write every map with unsaved edits now. No-op when there is none. */
  flush(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    for (const mapId of [...this._pending]) this.persistMap(mapId, 'edits')
  }

  /**
   * Write the atlas-card coordinates the user just dragged back into the
   * map's source JSON. In-memory state always updates so the card position
   * survives the session even if the disk write fails; in a live session
   * the move also rides a `__project/map.editor-data` op (atlas drags
   * happen with no live scene, so the Command/op-log path isn't available
   * — see AGENTS.md transport rule 2's project-op exception).
   */
  persistAtlasPosition(mapId: string, atlasX: number, atlasY: number): void {
    const mapResource = this.host.getMapResource(mapId)
    if (!mapResource?.mapData) return
    mapResource.mapData.editorData = withAtlasPosition(mapResource.mapData.editorData, atlasX, atlasY)
    this.persistMap(mapId, 'atlas-position')
    this.host.sendMapEditorDataChange(mapId, { atlasX, atlasY })
  }

  /**
   * Write a map's `MapData` back to its source JSON now. Best-effort — a
   * failure toasts what is unsaved, but the in-memory mutation stays so the
   * user still sees their change in the editor. A map that is no longer
   * part of the project (deleted meanwhile) is dropped, not recreated.
   */
  persistMap(mapId: string, part: UnsavedPart): void {
    const mapResource = this.host.getMapResource(mapId)
    if (!mapResource?.mapData) {
      this._pending.delete(mapId)
      return
    }
    this.host.collectPaintedTiles(mapId)
    if (writeMapData(this.io, this.host.projectPath(), mapResource.sourcePath, mapResource.mapData)) {
      this._pending.delete(mapId)
      this._failureShown = false
      return
    }
    this._pending.add(mapId)
    if (!this._failureShown) this.host.showSaveFailed(part, mapId)
    this._failureShown = true
  }
}
