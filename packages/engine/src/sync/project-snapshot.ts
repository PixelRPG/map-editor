/**
 * Project-snapshot wire shape — what the host transmits to a joiner
 * so it can edit the same project without having a local copy.
 *
 * The snapshot carries the JSON describing the project + each map
 * + each sprite-set, AND the binary sprite-set images (PNGs) the
 * sprite-sets reference, base64-encoded inline in the JSON wire
 * frame. `data:` / `http(s)://` / `file://` URL refs skip the on-disk read — both peers already have the value
 * via the bundled JSON itself.
 *
 * Pre-2026-06-01 the snapshot was schema-only and assumed both
 * peers shared a baseline asset bundle. For LAN Pair-Editing the
 * assumption is wrong — the joiner has no local copy of the host's
 * project — so the missing PNGs surfaced as: (a) silent fetch
 * failures inside Excalibur's `ImageSource`, (b) libxml2
 * `Entity: line 14: parser error : Extra content at the end of the
 * document` noise on stderr (GdkPixbuf's format-detector retried
 * the 404 body as SVG, librsvg parsed it as XML, found JSON), and
 * (c) a hung joiner UI with no visible toast.
 *
 * Why a separate snapshot type instead of "open the project's
 * folder over the wire"? The wire shape is a plain object with
 * exactly the fields the joiner needs to re-create the project on
 * disk, with no I/O ordering questions (which file does the maker
 * load first? what's the relative path layout?). The joiner just
 * iterates and writes.
 *
 * Wire-protocol compatibility: every breaking change bumps
 * `version`. Receivers reject snapshots with an unknown version
 * so a future host doesn't silently corrupt an older joiner. That holds for
 * the edits after the copy too.
 *
 * Raise it whenever an app of yesterday would pass over something in silence that two people make
 * together: a new op, action or condition, a new field that changes what one sees. Raise `LINE_VERSION`
 * with it, for the same copy goes to those who play along.
 *
 * Before 14 nobody looked at the number when two built together, so such an app can only be told that it
 * did not work.
 *
 * 2: an undo of tiles names the edit it takes back (`Operation.edit`).
 * 3: a map can be made bigger and smaller, and can begin at another cell than (0,0).
 * 4: a condition can ask about a person (`comes-along`, `talked-to`).
 * 5: a condition can ask about a task (`task-done`).
 * 6: somebody can go away (`go-away`), and be there only at times (`presence`).
 * 7: an action can change music and mood. An older app would take the sound for unused.
 * 8: a condition can ask what was answered to a question (`answered`).
 * 9: the copy of a map has the history of its tiles, and no edit after it says what lies below.
 * 10: a further player can be somebody of their own (`__project/more-heroes.set`).
 * 11: a condition can ask how many play (`players`).
 * 12: a condition can ask how many coins somebody has (`has-gold`).
 * 13: an action can show a picture over a head (`show-sign`). An older app would take that picture for unused.
 *     And somebody draws on a picture that is there (`__project/spriteset.pixels`): an older app would
 *     pass the strokes over.
 * 14: an action can leave a picture on the floor (`leave-trace`), for the same reason.
 *     And a stroke can name a tile of a sheet that grew into the next one (`tileNumbers`), which an older app drops.
 * 15: a trace on the floor says which way somebody went (`Trace.towards`). An older app would show it pointing up.
 * 16: a thing that is read can be lifted, and leaves something behind (`carriable.leaves`), also a picture of its own.
 * 17: a picture of a sheet moves by itself (`SpriteDataSet.moves`). An older app would show it standing still.
 * 18: a map that is there can get another ground (`map.floor`). An older app would rub out to the old one.
 * 19: a picture can move in a ready-made way that is kept by its name (`ReadyMovement`). An older app would show it standing still.
 * 20: a sheet says which buildings one makes of it (`SpriteSetData.buildings`). An older app would drop the list with
 *     an edit that gives the whole sheet.
 * 22: a building has the id of its picture, and the lists of two people are merged by it. An older app would make two
 *     of one that both make in the same moment.
 * 23: a picture can have steps of its own (`OwnMovement`), and somebody draws on them (`SpriteSetPixelsOp.step`,
 *     `__project/spriteset.moves`). An older app would show it standing still, and take the strokes for the picture's.
 * 24: `__project/spriteset.moves` says it for several tiles at once, for a whole ground flows with one tap. An older app
 *     would take it for a tile without a number.
 */

import { GameProjectFormat } from '../format/GameProjectFormat.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { SpriteSetFormat } from '../format/SpriteSetFormat.ts'
import { receivedFile, receivedSheet } from '../services/received-file.ts'
import { isSkinFilePath, receivedSkinFile } from '../services/skin-file.ts'
import type { TakenOffMap } from '../services/friends-work.ts'
import type { TileHistoryCopy } from '../services/tile-history-copy.ts'
import { resolveUiSkin } from '../services/ui-skin.ts'
import type { GameProjectData, MapData, SpriteSetData } from '../types/index.ts'
import type { SnapshotOpWatermark } from './op-watermark.ts'
import { historyCopyError, historyLength, MOST_HISTORY } from './received-history.ts'
import { assertProjectPaths, assertSnapshotFiles } from './project-paths.ts'
import { assertProjectFilename, assertStaysInside, snapshotDirname } from './snapshot-paths.ts'

export const PROJECT_SNAPSHOT_VERSION = 24

export interface ProjectSnapshot {
  /** Schema version. Receivers reject mismatched versions. */
  version: typeof PROJECT_SNAPSHOT_VERSION
  /**
   * Filename the joiner should write the GameProjectData under
   * (relative to the sandbox target directory). Carried explicitly
   * so the joiner doesn't have to derive it from project metadata.
   * Defaults to `game-project.json` on the host.
   */
  projectFilename: string
  /** Top-level project descriptor. */
  project: GameProjectData
  /**
   * Per-map JSON payload keyed by the `path` field of the matching
   * `MapReference` inside `project.maps[]`. Caller writes each
   * `data` to `${targetDir}/${path}`. `taken`: what undos took off the map and
   * an edit can still bring back. It goes to no file. Read it with
   * `receivedTaken`. `history`: who painted what, for the undos and redos to
   * come.
   */
  maps: Array<{ path: string; data: MapData; taken?: TakenOffMap; history?: TileHistoryCopy }>
  /**
   * Per-sprite-set entry: the JSON descriptor plus any binary
   * images the descriptor references (typically the single PNG
   * pointed at by `data.image.path`).
   *
   * `path` — the sprite-set JSON's location relative to the
   * project root, matching the `SpriteSetReference.path` field
   * inside `project.spriteSets[]`. Caller writes `data` to
   * `${targetDir}/${path}`.
   *
   * `images` — base64-encoded binaries. Each entry's `path` is
   * the on-disk path RELATIVE TO THE SPRITE-SET JSON's directory
   * (matching `data.image.path` verbatim) so the receiver can
   * reconstruct the same on-disk layout. Empty / absent for
   * sprite-sets whose `data.image.path` is a `data:`/URL ref —
   * those carry the bytes inline in the JSON itself and don't
   * need a separate transfer.
   *
   * A receiver treats a missing list or missing `images` as empty.
   */
  spriteSets: Array<{
    path: string
    data: SpriteSetData
    images?: Array<{ path: string; base64: string }>
  }>
  /**
   * The project's own window picture, base64, for the place `project.ui.skin`
   * names. Optional: most projects have none.
   */
  skinPicture?: string
  /**
   * Host's command-op seq watermark, read synchronously at capture
   * START (before any state is serialised). The joiner skips buffered
   * held ops from `peerId` with `seq < nextSeq` — their effects
   * are guaranteed inside this snapshot (the host applies a command
   * before stamping + sending its op, so any op sequenced before the
   * watermark read had already mutated the captured state). Optional:
   * absent on snapshots from hosts without an attached engine
   * (shouldn't happen — hosts always have one); receivers then replay
   * every buffered op and rely on idempotent re-apply.
   */
  opWatermark?: SnapshotOpWatermark
  /**
   * Which of the host's games this is, the same every time it is shared, so
   * that a guest finds their earlier copy. Says nothing else, and is
   * optional: a host cannot always tell.
   */
  gameId?: string
  /**
   * Who drew what on the pictures of the sheets, by the maker's own
   * `PictureEdits`, which checks it: an undo to come has to know it. It goes to no file.
   */
  drawn?: unknown
  /** The place this guest has at the host's table, from 0; no other guest has the same. */
  seat?: number
}

const GAME_ID = /^[0-9a-f]{64}$/

/**
 * Serialize a snapshot for the wire. Uses the project's normal
 * Format classes so the same JSON dialect ships over the wire as
 * lands on disk.
 */
export function serializeProjectSnapshot(snapshot: ProjectSnapshot): string {
  return JSON.stringify({
    version: snapshot.version,
    projectFilename: snapshot.projectFilename,
    project: snapshot.project,
    maps: snapshot.maps,
    spriteSets: snapshot.spriteSets,
    ...(snapshot.skinPicture ? { skinPicture: snapshot.skinPicture } : {}),
    ...(snapshot.opWatermark ? { opWatermark: snapshot.opWatermark } : {}),
    ...(snapshot.gameId ? { gameId: snapshot.gameId } : {}),
    ...(snapshot.drawn ? { drawn: snapshot.drawn } : {}),
    ...(snapshot.seat === undefined ? {} : { seat: snapshot.seat }),
  })
}

/**
 * Parse + validate a snapshot received from the wire. Throws on
 * malformed shape, unknown version, or path-traversal attempts.
 */
export function parseProjectSnapshot(raw: string): ProjectSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    throw new Error(`parseProjectSnapshot: invalid JSON (${(err as Error).message})`)
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('parseProjectSnapshot: not an object')
  }
  const obj = parsed as Partial<ProjectSnapshot>
  if (obj.version !== PROJECT_SNAPSHOT_VERSION) {
    throw new Error(
      `parseProjectSnapshot: unsupported version ${String(obj.version)} (expected ${PROJECT_SNAPSHOT_VERSION})`,
    )
  }
  if (typeof obj.projectFilename !== 'string') {
    throw new Error('parseProjectSnapshot: missing projectFilename')
  }
  assertProjectFilename(obj.projectFilename)
  if (!obj.project || typeof obj.project !== 'object') {
    throw new Error('parseProjectSnapshot: missing project')
  }
  if (!Array.isArray(obj.maps)) {
    throw new Error('parseProjectSnapshot: maps must be an array')
  }
  let room = MOST_HISTORY
  for (const m of obj.maps) {
    if (!m || typeof m !== 'object' || typeof m.path !== 'string' || !m.data) {
      throw new Error('parseProjectSnapshot: malformed maps entry')
    }
    if (m.history === undefined) continue
    const wrong = historyCopyError(m.history, room)
    if (wrong) throw new Error(`parseProjectSnapshot: the history of "${m.path}" cannot be used: ${wrong}`)
    room -= historyLength(m.history)
  }
  // A host always sends `spriteSets`; a copy without it has none.
  if (obj.spriteSets === undefined) {
    obj.spriteSets = []
  } else if (!Array.isArray(obj.spriteSets)) {
    throw new Error('parseProjectSnapshot: spriteSets must be an array (or omitted)')
  } else {
    for (const s of obj.spriteSets) {
      if (!s || typeof s !== 'object' || typeof s.path !== 'string' || !s.data) {
        throw new Error('parseProjectSnapshot: malformed spriteSets entry')
      }
      // Binary images: optional. Validate shape + path safety + that
      // base64 looks like base64 (cheap surface check — full decode
      // happens at apply time). Receiver-side strictness keeps a
      // malicious or buggy host from smuggling absolute paths or
      // non-base64 garbage through.
      if (s.images === undefined) {
        s.images = []
      } else if (!Array.isArray(s.images)) {
        throw new Error('parseProjectSnapshot: spriteSets[].images must be an array (or omitted)')
      } else {
        for (const img of s.images) {
          if (!img || typeof img !== 'object' || typeof img.path !== 'string' || typeof img.base64 !== 'string') {
            throw new Error('parseProjectSnapshot: malformed spriteSets[].images entry')
          }
          // base64 alphabet check — RFC 4648 standard `[A-Za-z0-9+/=]`.
          // An empty string is allowed (corner case: a zero-byte
          // image), but any other invalid character fails fast.
          if (img.base64.length > 0 && !/^[A-Za-z0-9+/=]+$/.test(img.base64)) {
            throw new Error(`parseProjectSnapshot: spriteSets[].images[].base64 contains non-base64 characters`)
          }
        }
      }
    }
  }
  assertProjectPaths(obj.project)
  assertSnapshotFiles(obj.maps, obj.spriteSets)
  // `opWatermark` is optional (without it the receiver
  // replays every held op). When present it must
  // be well-formed; a malformed watermark would silently skip the
  // wrong ops, so reject the snapshot instead.
  if (obj.opWatermark !== undefined) {
    const wm = obj.opWatermark as Partial<SnapshotOpWatermark> | null
    if (
      !wm ||
      typeof wm !== 'object' ||
      typeof wm.peerId !== 'string' ||
      wm.peerId.length === 0 ||
      typeof wm.nextSeq !== 'number' ||
      !Number.isInteger(wm.nextSeq) ||
      wm.nextSeq < 0 ||
      (wm.projectNextSeq !== undefined && !(Number.isInteger(wm.projectNextSeq) && wm.projectNextSeq >= 0))
    ) {
      throw new Error('parseProjectSnapshot: malformed opWatermark (expected { peerId: string, nextSeq: int >= 0 })')
    }
  }
  if (obj.gameId !== undefined && (typeof obj.gameId !== 'string' || !GAME_ID.test(obj.gameId))) {
    throw new Error('parseProjectSnapshot: malformed gameId')
  }
  return obj as ProjectSnapshot
}

/**
 * Function the caller supplies for writing a file. Async + path-
 * relative — `applyProjectSnapshot` resolves all paths against the
 * target sandbox directory before calling.
 */
export type SnapshotWriteFile = (absolutePath: string, contents: string) => Promise<void>

/**
 * Function the caller supplies for writing a binary file. Used by
 * the sprite-set image transfer path — applyProjectSnapshot
 * decodes the base64 payload and hands the raw bytes here. Caller
 * is responsible for creating parent directories.
 *
 * Optional on {@link applyProjectSnapshot}: a snapshot with no
 * `images` entries (all sprite-sets use
 * `data:`/URL refs) can be applied with text-only writers. When
 * `images` ARE present and `writeBinaryFile` is omitted,
 * applyProjectSnapshot throws — silent skip would leave the
 * joiner with the same missing-PNG state that motivated this
 * field in the first place.
 */
export type SnapshotWriteBinaryFile = (absolutePath: string, bytes: Uint8Array) => Promise<void>

/**
 * Path-joiner the caller supplies. Decoupled from a specific I/O
 * binding so this module stays platform-agnostic — the maker (GJS)
 * passes `Gio.File`-based composition; tests pass a POSIX
 * stringifier.
 */
export type SnapshotPathJoin = (...segments: string[]) => string

/**
 * Path-dirname the caller supplies. Used to resolve a sprite-set
 * image's on-disk location: the image's `path` field is relative
 * to the sprite-set JSON's directory, so we need `dirname(spriteSetPath)`
 * plus `image.path` to get the absolute target. Default
 * implementation strips the last `/`-separated segment — sufficient
 * for the snapshot's normalised wire paths (always `/`).
 */
export type SnapshotPathDirname = (path: string) => string

/**
 * Write every file in the snapshot to `targetDir`. Mutates nothing
 * in memory — the only side effect is the `writeFile` invocations.
 *
 * After this resolves, the caller can hand `targetDir` to
 * `engine.loadProject(targetDir/projectFilename)` to actually load
 * the sandbox project.
 *
 * Defence-in-depth: `parseProjectSnapshot` already rejected unsafe
 * paths on the wire, but the snapshot may also be constructed in-
 * process (caller passes a literal). Re-validate here so EVERY
 * `writeFile` call is guaranteed safe regardless of how the
 * snapshot reached us. The caller-supplied `joinPath` is also re-
 * inspected with the same rules in case it returns something that
 * normalises to outside `targetDir` (e.g. naive `${a}/${b}` with
 * `b = "../etc/passwd"`).
 */
export async function applyProjectSnapshot(
  snapshot: ProjectSnapshot,
  targetDir: string,
  writeFile: SnapshotWriteFile,
  joinPath: SnapshotPathJoin,
  writeBinaryFile?: SnapshotWriteBinaryFile,
  dirname: SnapshotPathDirname = snapshotDirname,
): Promise<void> {
  // Pre-flight: the snapshot may have been constructed locally
  // (parseProjectSnapshot wouldn't have run), so re-assert every
  // path is sandbox-safe BEFORE any I/O.
  assertProjectFilename(snapshot.projectFilename)
  assertProjectPaths(snapshot.project)
  assertSnapshotFiles(snapshot.maps, snapshot.spriteSets ?? [])
  // Fail fast if the snapshot carries binary payloads but no
  // binary writer was provided — silently skipping would
  // reproduce the pre-fix "joiner has JSON but no PNG" bug.
  const needsBinary = (snapshot.spriteSets ?? []).some((s) => (s.images ?? []).length > 0)
  if (needsBinary && !writeBinaryFile) {
    throw new Error('applyProjectSnapshot: snapshot has binary images but no writeBinaryFile callback was supplied')
  }

  // Project descriptor first — it's the entry point the engine
  // loads, and writing it last would leave a half-state if a map
  // write fails mid-loop. The caller is responsible for not
  // initiating the engine load until this function's promise
  // resolves — at that point sprite-sets + maps are on disk too.
  const projectPath = joinPath(targetDir, snapshot.projectFilename)
  assertStaysInside(targetDir, projectPath, 'projectFilename')
  await writeFile(projectPath, GameProjectFormat.serialize(snapshot.project))

  if (snapshot.skinPicture !== undefined && writeBinaryFile) {
    const path = resolveUiSkin(snapshot.project.ui?.skin).image?.path
    const bytes = receivedSkinFile(snapshot.skinPicture)
    // Without it the windows are drawn from the base picture: no reason to refuse the whole project.
    if (bytes && isSkinFilePath(path)) {
      const picturePath = joinPath(targetDir, path)
      assertStaysInside(targetDir, picturePath, 'skinPicture')
      await writeBinaryFile(picturePath, bytes)
    } else console.warn('[project-snapshot] left out a window picture that cannot be used')
  }

  for (const entry of snapshot.maps) {
    const mapPath = joinPath(targetDir, entry.path)
    assertStaysInside(targetDir, mapPath, `maps[${entry.path}]`)
    await writeFile(mapPath, MapFormat.serialize(entry.data))
  }

  // Sprite-sets after maps. Without these, every map's tile
  // graphics fail to resolve at engine-load time (2026-06-01
  // hand-test: `FetchError: spritesets/<id>.json … nicht
  // gefunden`). Pre-fix the snapshot only included maps;
  // post-fix the host emits the full set + the receiver writes
  // them alongside.
  for (const entry of snapshot.spriteSets ?? []) {
    const spriteSetPath = joinPath(targetDir, entry.path)
    assertStaysInside(targetDir, spriteSetPath, `spriteSets[${entry.path}]`)
    const data = receivedSheet(entry.data)
    await writeFile(spriteSetPath, SpriteSetFormat.serialize(data))

    // Binary images sit alongside the sprite-set JSON; the path
    // recorded in `images[].path` is RELATIVE to the JSON's
    // directory (mirrors `data.image.path`), so join with the
    // JSON's dirname rather than `targetDir` directly.
    const spriteSetDir = dirname(spriteSetPath)
    for (const img of entry.images ?? []) {
      const imagePath = joinPath(spriteSetDir, img.path)
      assertStaysInside(targetDir, imagePath, `spriteSets[${entry.path}].images[${img.path}]`)
      // Without it the picture counts as missing: no reason to refuse the whole project.
      const bytes = img.path === data.image?.path ? receivedFile(img.path, 'picture', img.base64) : null
      if (bytes) await writeBinaryFile!(imagePath, bytes)
      else console.warn(`[project-snapshot] left out the picture "${img.path}", which cannot be used`)
    }
  }
}
