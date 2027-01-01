import GLib from '@girs/glib-2.0'
import {
  applySpriteSetReference,
  type GameProjectResource,
  isPlainFilename,
  isProjectRelativePath,
  licenceFileOf,
  type MapData,
  receivedFile,
  type SpriteSetAddPayload,
  type SpriteSetData,
  SpriteSetResource,
} from '@pixelrpg/engine'
import type { SpriteSetChoice, SpriteSetImportResult } from '@pixelrpg/gjs'

import type { DeletedParts } from './deleted-parts.ts'
import type { DeletedSheets, ReadSheet } from './deleted-sheets.ts'
import { SHIPPED_SHEET_IDS, spriteSetLabel } from './figures.ts'
import type { PictureEdits } from './picture-edits.ts'
import { asPng } from './png-file.ts'
import { type Afterwards, broadcastSpriteSetAdd, type ProjectSyncSession } from './project-store-broadcast.ts'
import type { ProjectStoreEvents, ProjectStoreNotice } from './project-store-events.ts'
import { duplicateMapName } from './project-store-maps.ts'
import {
  type ProjectStoreIo,
  readSpriteSetDescriptor,
  type SpriteSetPaths,
  spriteSetPaths,
  writeSpriteSetDescriptor,
} from './project-store-persistence.ts'
import { buildImportedSpriteSetData, nextFreeGid, uniqueIdFrom, withImagePath } from './project-store-sprite-sets.ts'
import type { SharedFiles } from './shared-files.ts'
import type { SheetsOnMaps } from './sheets-on-maps.ts'
import type { StarterPack } from './starter-packs.ts'
import type { TypedEmitter } from './typed-emitter.ts'

/** What {@link ComingSheets} needs of the open project. */
export interface ComingSheetsHost {
  io(): ProjectStoreIo
  resource(): GameProjectResource | null
  /** Every map of the game, with what was edited on it. */
  maps(): MapData[]
  /** The line to the friends, `null` without one. */
  session(): ProjectSyncSession | null
  /** What makes an id of this device differ from that of a friend. */
  idMark(): string | undefined
  /** Whether the game has the sheet, also while it is still being read. */
  isThere(id: string): boolean
  /** Where the files of a sheet lie, `null` for an id that is no plain name. */
  paths(id: string): SpriteSetPaths | null
  /** The sheet as it is in the game. */
  read(id: string): ReadSheet
  saveProject(): void
  addCredit(credit: StarterPack['credit']): void
  readonly files: Pick<SharedFiles, 'marksOfSheet' | 'own' | 'theirSheet' | 'want'>
  readonly pictures: Pick<PictureEdits, 'copy' | 'forget' | 'takeOver'>
  readonly mapSheets: Pick<SheetsOnMaps, 'name' | 'putBack'>
  readonly deletedSheets: Pick<DeletedSheets, 'cameBack' | 'comesBack' | 'of' | 'pictureOf' | 'take' | 'toBringBack'>
  readonly deleted: Pick<DeletedParts, 'drop' | 'list'>
}

/**
 * Every way a sheet comes into the game: somebody here brings it in, alone or
 * in a starter pack, a friend sends it, or it comes back after it was deleted.
 * Each goes the same way: the files are written first, then the project names
 * the sheet, and only then is it read. The friends hear of one that came from
 * here before it is read, or an edit of it could overtake it.
 *
 * Until it is read the game has the sheet, but nobody can draw with it, and an
 * edit a friend makes of it has to wait: see {@link loading}.
 */
export class ComingSheets {
  /** Sheets that are being loaded; an edit a peer makes of one waits for it. */
  private readonly _loading = new Map<string, Promise<void>>()

  constructor(
    private readonly _host: ComingSheetsHost,
    private readonly _events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {}

  private get io(): ProjectStoreIo {
    return this._host.io()
  }

  private get resource(): GameProjectResource | null {
    return this._host.resource()
  }

  private get _session(): ProjectSyncSession | null {
    return this._host.session()
  }

  /** Whether any sheet is being read right now. */
  get isLoading(): boolean {
    return this._loading.size > 0
  }

  /** Done when the sheet is read; `undefined` when it is not being read. */
  loading(id: string): Promise<void> | undefined {
    return this._loading.get(id)
  }

  /**
   * Import a sprite set into the project: finalise a unique id + a
   * non-overlapping `firstGid`, copy the source image into
   * `spritesets/<id>.png`, write `spritesets/<id>.json`, register the
   * reference in `game-project.json`, and load it into the live
   * resource map so it's usable without reopening the project. Returns
   * the new set as a {@link SpriteSetChoice} for the character dialog to
   * select, or `null` if the copy/write failed. Broadcasts the set to
   * peers (chunked — carries the image bytes). `quiet` leaves it to the
   * caller to say how it went. `isPack` keeps the id: a pack is found by it,
   * and two people who add the same one add the same thing. `isShown`: what
   * becomes of it is on screen at once, so only a failure is told.
   */
  async import(
    { data, sourcePath, image }: SpriteSetImportResult,
    { quiet = false, isPack = false, isShown = false }: { quiet?: boolean; isPack?: boolean; isShown?: boolean } = {},
  ): Promise<SpriteSetChoice | null> {
    const notify = (notice: ProjectStoreNotice) => {
      if (!quiet) this._events.emit('notice', notice)
    }
    const resource = this.resource
    if (!resource?.data) return null
    const taken = isPack ? resource.spriteSets.keys() : [...this._namedIds(resource), ...SHIPPED_SHEET_IDS]
    const id = uniqueIdFrom(data.id, new Set(taken), 'item', isPack ? undefined : this._host.idMark())
    const paths = spriteSetPaths(resource.path, id)
    const finalData = buildImportedSpriteSetData(data, id, paths.imageFile)
    const licence = licenceFileOf(`spritesets/${id}.json`, finalData)
    if (licence) this._host.files.own(licence)

    const isThere = image ? this.io.writeBinary(paths.image, image) : this.io.copy(sourcePath, paths.image)
    if (!isThere) {
      notify({ kind: 'image-copy-failed' })
      return null
    }
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, finalData)) {
      notify({ kind: 'sprite-set-save-failed' })
      return null
    }

    resource.data.spriteSets.push({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid: nextFreeGid(resource.data.spriteSets, resource.spriteSets),
    })
    // A pack keeps its id, and this is a new one.
    this._host.deletedSheets.take(id)
    this._host.pictures.forget(id)
    this._host.saveProject()
    // Sync to peers (chunked — carries the image bytes). Best-effort:
    // a read failure just means peers won't get this set live. Before it is
    // loaded here: from then on it can be edited, and an edit that overtakes
    // its sheet is lost for them.
    if (this._session) {
      const bytes = this.io.readBinary(paths.image)
      if (bytes)
        broadcastSpriteSetAdd(
          this._session,
          finalData,
          GLib.base64_encode(asPng(bytes)),
          this._host.files.marksOfSheet(finalData),
        )
    }
    await this._readBack(paths.descriptor, id, 'Imported')
    // Deleted meanwhile, or another game is open.
    if (resource !== this.resource || !this._host.isThere(id)) return null
    this._events.emit('sprite-sets-changed', { spriteSetId: id })
    if (!isShown)
      notify({
        kind: 'sprite-set-imported',
        name: spriteSetLabel(id, finalData),
        tilesetId: finalData.kind === 'tileset' ? id : null,
      })
    return { id, name: finalData.name }
  }

  /** The sheets there are, and the ones whose file is missing or that were deleted: those come back, and are not another picture then. */
  private _namedIds(resource: GameProjectResource): string[] {
    const listed = [resource.data, ...this._host.maps()].flatMap(
      ({ spriteSets }) => spriteSets?.map(({ id }) => id) ?? [],
    )
    // Tiles of a deleted map name them, too, and it can come back.
    const gone = this._host.deleted.list('sheet').map(({ sheet }) => sheet.id)
    return [...resource.spriteSets.keys(), ...listed, ...gone]
  }

  /**
   * Put a starter pack on the open map: copy it into the project when it
   * is not there yet (the ordinary chunked sprite-set add, so peers get
   * it too), write its credit, and add the set to the map `mapId`.
   *
   * Idempotent — every step checks before it writes, so a second call
   * changes nothing and a pack the project already holds (the
   * `blank-starter` one) is only attached. Returns the set's id, or `null`
   * when the copy failed.
   *
   * The map's reference is persisted and broadcast whole
   * (`map.spritesets.set`), so peers converge on the same map JSON.
   */
  async addPack(
    pack: StarterPack,
    descriptorPath: string,
    mapId: string | null,
    options: { quiet?: boolean; isShown?: boolean } = {},
  ): Promise<{ spriteSetId: string } | null> {
    const resource = this.resource
    if (!resource?.data) return null
    let spriteSetId = pack.id
    if (!resource.data.spriteSets.some((s) => s.id === pack.id)) {
      const data = readSpriteSetDescriptor(descriptorPath)
      if (!data) {
        if (!options.quiet) this._events.emit('notice', { kind: 'image-copy-failed' })
        return null
      }
      const sourcePath = GLib.build_filenamev([GLib.path_get_dirname(descriptorPath), data.image?.path ?? ''])
      // Before the set is sent: whoever gets it asks for the licence at once.
      this._copyLicenseFile(descriptorPath, data, pack.id)
      const imported = await this.import({ data: { ...data, id: pack.id }, sourcePath }, { ...options, isPack: true })
      if (!imported) return null
      spriteSetId = imported.id
    }
    this._host.addCredit(pack.credit)

    if (mapId) this._host.mapSheets.name(mapId, spriteSetId)
    return { spriteSetId }
  }

  /**
   * Apply an inbound sprite-set import from a peer: write the image +
   * descriptor into this project's `spritesets/`, register the
   * reference (keeping the sender's id so characters that reference it
   * still resolve), load it live, persist, and notify. Idempotent —
   * re-applying overwrites the same files + replaces the ref by id.
   */
  receive(
    sent: SpriteSetAddPayload,
    from?: string,
    afterwards: Afterwards = (run) => run(),
  ): Partial<SpriteSetAddPayload> | boolean {
    const resource = this.resource
    if (!resource?.data) return false
    const id = sent.data.id
    // SECURITY: `id` is peer-supplied and feeds filesystem paths. The
    // path builder is gated on `isPlainFilename` so a malicious peer
    // can't escape `spritesets/` (path traversal). We also DERIVE the
    // image filename from the validated id rather than trusting the
    // peer's `image.path`, and normalise the descriptor to match — so
    // the only peer string that touches the FS is the vetted id.
    const paths = this._host.paths(id)
    // `http:a.example?x` is one plain segment, and an address once `.png` is behind it.
    if (!paths || !isProjectRelativePath(paths.imageFile)) {
      console.warn('[ProjectStore] Rejected peer sprite-set with unsafe id:', id)
      return false
    }
    // Ours has every edit that is in theirs, and maybe one that is still on its way to them.
    const ours = sent.isBack ? this._asItWas(id) : null
    const payload = { ...sent, ...ours }
    // Both took it back, or it never went here.
    if (ours && this._host.isThere(id)) return ours
    if (!ours) this._host.pictures.forget(id)
    const picture = receivedFile(paths.imageFile, 'picture', payload.imageBase64)
    if (!picture) {
      console.warn('[ProjectStore] Left out the picture of a sprite set from a peer:', id)
      this._events.emit('notice', { kind: 'files-left-out', names: [payload.data.name || id] })
    } else if (!this.io.writeBinary(paths.image, picture)) {
      console.warn('[ProjectStore] Failed to write peer sprite-set image:', paths.image)
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return false
    }
    const theirs = withImagePath(this._host.files.theirSheet(payload.data, payload.marks), paths.imageFile)
    if (!writeSpriteSetDescriptor(this.io, paths.descriptor, theirs))
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
    // gid space is per-peer; the sender's value may collide with ours, so we
    // assign our own. On re-apply REUSE the existing firstGid — recomputing
    // would shift it (once the set's sprites are loaded `nextFreeGid` counts
    // this set too), breaking the documented idempotency and the tile-id space.
    const existingRef = resource.data.spriteSets.find((r) => r.id === id)
    const firstGid =
      typeof existingRef?.firstGid === 'number'
        ? existingRef.firstGid
        : nextFreeGid(resource.data.spriteSets, resource.spriteSets)
    applySpriteSetReference(resource.data, {
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid,
    })
    this._host.saveProject()
    const deleted = this._host.deletedSheets.take(id)
    // It is as it was, so nothing is left to bring back.
    if (ours) this._host.deleted.drop('sheet', id)
    // A friend who came while it was gone does not have it before it is passed on, and would leave it off the maps.
    if (payload.isBack && deleted) afterwards(() => this._host.mapSheets.putBack(id, deleted.onMaps))
    void (async () => {
      await this._readBack(paths.descriptor, id, 'Peer', () => {
        if (!ours) this._host.pictures.takeOver(payload.drawn, id)
      })
      this._events.emit('sprite-sets-changed', { spriteSetId: id })
      const licence = licenceFileOf(`spritesets/${id}.json`, payload.data)
      if (licence) this._host.files.want([licence], from)
      if (deleted?.by === 'us') this._events.emit('notice', { kind: 'sheet-back', name: payload.data.name || id })
    })()
    return ours ?? true
  }

  /** A sheet that is here or was, as an add carries it; `null` when that is not known any more. */
  private _asItWas(id: string): Pick<SpriteSetAddPayload, 'data' | 'imageBase64' | 'drawn'> | null {
    const isHere = this._host.isThere(id)
    const sheet = isHere ? this._host.read(id) : this._host.deletedSheets.of(id)
    // One that is here stays as it is, also when its picture is missing; one that is not is no use without.
    if (!sheet?.data || (!sheet.image && !isHere)) return null
    const imageBase64 = sheet.image ? GLib.base64_encode(asPng(sheet.image)) : ''
    return { data: { ...sheet.data, id }, imageBase64, drawn: this._host.pictures.copy(id) }
  }

  /**
   * Bring a sheet of {@link DeletedSheets.toBringBack} back, on the maps that had it.
   * Beside another one with its id it gets one of its own. Answers the id once
   * its picture is loaded, `null` when it is not back.
   */
  async bringBack(sheetId: string): Promise<string | null> {
    const kept = this._host.deletedSheets.toBringBack().find(({ sheet }) => sheet.id === sheetId)
    const image = kept && this._host.deletedSheets.pictureOf(sheetId)
    if (!kept || !image) return null
    const sheet = this._host.isThere(sheetId) ? this.beside(kept.sheet) : kept.sheet
    const { id } = sheet
    this._host.deletedSheets.comesBack(sheet, image, kept.onMaps)
    const isLoaded = this.comeBack(sheet, image)
    // It is in the game before its picture is loaded, or it could not be written.
    if (!this._host.isThere(id)) return null
    this._host.deletedSheets.cameBack(kept)
    await isLoaded
    return id
  }

  /** `sheet` with an id and a name that no other has. */
  beside(sheet: SpriteSetData): SpriteSetData {
    const taken = this.resource ? this._namedIds(this.resource) : []
    const id = uniqueIdFrom(sheet.id, new Set(taken), 'item', this._host.idMark())
    const names = [...(this.resource?.spriteSets.values() ?? [])].map(({ data }) => data.name)
    const name = names.includes(sheet.name) ? duplicateMapName(sheet.name, names, '%s') : sheet.name
    return { ...withImagePath(sheet, `${id}.png`), id, name }
  }

  /** A deleted sheet is back as `data` and `image` say, also on the maps that had it, and the friends get it again. */
  async comeBack(data: SpriteSetData, image: Uint8Array): Promise<void> {
    const { id } = data
    const resource = this.resource
    const paths = this._host.paths(id)
    if (!resource || !paths) return
    if (!this.io.writeBinary(paths.image, image) || !writeSpriteSetDescriptor(this.io, paths.descriptor, data)) {
      this._events.emit('notice', { kind: 'sprite-set-save-failed' })
      return
    }
    const onMaps = this._host.deletedSheets.take(id)?.onMaps ?? []
    resource.data.spriteSets.push({
      id,
      path: `./spritesets/${id}.json`,
      type: 'spriteset',
      firstGid: nextFreeGid(resource.data.spriteSets, resource.spriteSets),
    })
    this._host.saveProject()
    broadcastSpriteSetAdd(this._session, data, GLib.base64_encode(asPng(image)), {
      isBack: true,
      drawn: this._host.pictures.copy(id),
      ...this._host.files.marksOfSheet(data),
    })
    this._host.mapSheets.putBack(id, onMaps)
    await this._readBack(paths.descriptor, id, 'Imported')
    if (resource === this.resource && this._host.isThere(id))
      this._events.emit('sprite-sets-changed', { spriteSetId: id })
  }

  /**
   * The descriptor names its licence file (`properties.licenseFile`); the
   * copy in the project carries it along, so the licence travels with the art.
   */
  private _copyLicenseFile(descriptorPath: string, data: SpriteSetData, id: string): void {
    const file = data.properties?.licenseFile
    const paths = this._host.paths(id)
    if (typeof file !== 'string' || !isPlainFilename(file) || !paths) return
    const from = GLib.build_filenamev([GLib.path_get_dirname(descriptorPath), file])
    this.io.copy(from, GLib.build_filenamev([GLib.path_get_dirname(paths.descriptor), file]))
  }

  /**
   * {@link _loadLive}, with edits of the sheet waiting until it is there and `first` is done.
   * A sheet that is deleted and taken back while it is being read is read twice. Only the last one counts:
   * what somebody did to the sheet of the first would be gone when the second takes its place.
   */
  private async _readBack(
    descriptorPath: string,
    id: string,
    origin: 'Peer' | 'Imported',
    first: () => void = () => {},
  ): Promise<void> {
    const isLast = () => this._loading.get(id) === loading
    const loading: Promise<void> = this._loadLive(descriptorPath, id, origin, isLast).then(first)
    this._loading.set(id, loading)
    await loading
    if (isLast()) this._loading.delete(id)
    else await this._loading.get(id)
  }

  /**
   * Load a freshly-written descriptor into the live resource map so the
   * set is usable without reopening the project. Best-effort: a load
   * failure leaves the files + the reference in place, only the live
   * preview is missing until the project is reopened.
   */
  private async _loadLive(
    descriptorPath: string,
    id: string,
    origin: 'Peer' | 'Imported',
    isLast: () => boolean,
  ): Promise<void> {
    const resource = this.resource
    if (!resource) return
    try {
      const engineSet = new SpriteSetResource(descriptorPath, { headless: false })
      await engineSet.load()
      // Deleted while it loaded, and maybe taken back.
      if (!isLast() || !resource.data.spriteSets.some((ref) => ref.id === id)) return
      resource.spriteSets.set(id, engineSet)
      // One can name the sheet since before it was here.
      for (const map of resource.maps.values()) map.takeSpriteSets()
    } catch (err) {
      console.warn(`[ProjectStore] ${origin} sprite-set written but failed to load live:`, err)
    }
  }
}
