import {
  isSameValue,
  type PictureMovement,
  SPRITESET_MOVES_KIND,
  SPRITESET_UPDATE_KIND,
  type SpriteSetData,
  SpriteSetFormat,
  type SpriteSetReference,
  type ValueOp,
  withMoves,
} from '@pixelrpg/engine'

import type { DeletedParts, PartOf } from './deleted-parts.ts'
import type { DrawnSheet } from './picture-edits.ts'
import type { SheetEdits } from './sheet-edits.ts'
import type { StepEdits } from './step-edits.ts'

/** A sheet and the file of its picture, as far as they could be read. */
export interface ReadSheet {
  data: SpriteSetData | undefined
  image: Uint8Array | null
}

/** A deleted sheet, as both sides of a session remember it while the game is open. */
export interface GoneSheet extends ReadSheet {
  /** A friend who draws with one deleted by us sends it back, and that has to be said here. */
  readonly by: 'us' | 'friend'
  /** The maps it was on, and those a friend put it on meanwhile. */
  readonly onMaps: Set<string>
}

/** What {@link DeletedSheets} needs of the open project. */
export interface DeletedSheetsHost {
  /** What was deleted here on purpose, for 30 days. */
  readonly parts: DeletedParts
  /** Whether the game has the sheet, also while it is still being read. */
  isThere(id: string): boolean
  /** The sheet as it is in the game. */
  read(id: string): ReadSheet
  /** `sheet` with an id and a name that no other has. */
  beside(sheet: SpriteSetData): SpriteSetData
  takeTheirPictures: SheetEdits['takeTheirPictures']
  settled: StepEdits['settled']
}

/** Whether a file can hold it: what a friend sends may be anything. */
function isSheet(value: unknown): value is SpriteSetData {
  try {
    SpriteSetFormat.serialize(value as SpriteSetData)
    return true
  } catch {
    return false
  }
}

/** Whether both are the same under the id `id`, also in what somebody drew: a stroke changes the picture alone. */
function isSameSheet(id: string, one: ReadSheet, other: ReadSheet): boolean {
  if (!one.data || !other.data || !isSameValue({ ...one.data, id }, { ...other.data, id })) return false
  const [bytes, others] = [one.image, other.image]
  return !!bytes && bytes.length === others?.length && bytes.every((byte, at) => byte === others[at])
}

/**
 * The sheets that were deleted, as they have to be should they come back. Both
 * sides keep them, and edits that were on their way still go in: so both have
 * the same again, whoever takes it back. {@link DeletedParts} keeps those
 * deleted here for longer, and what goes into a sheet goes in there too.
 */
export class DeletedSheets {
  private readonly _gone = new Map<string, GoneSheet>()

  constructor(private readonly _host: DeletedSheetsHost) {}

  /** Another game is open, or none. */
  clear(): void {
    this._gone.clear()
  }

  /** Keep a sheet somebody here deletes on purpose, also after the app was closed. Without its picture there is no way back. */
  keep(id: string, sheet: ReadSheet, onMaps: readonly string[]): void {
    const { data, image } = sheet
    this._keepOlderBeside(id, sheet)
    if (data && image) this._host.parts.keep({ kind: 'sheet', sheet: { ...data, id }, onMaps }, image)
  }

  /** It goes now, whoever deletes it. */
  goes(id: string, sheet: GoneSheet): void {
    this._keepOlderBeside(id, sheet)
    this._gone.set(id, sheet)
  }

  /** The sheet as it would come back; `undefined` when it is there or was never here. */
  of(id: string): GoneSheet | undefined {
    return this._host.isThere(id) ? undefined : this._gone.get(id)
  }

  /** It is back, or another one has its id now: what is known of it is not needed any more. */
  take(id: string): GoneSheet | undefined {
    const sheet = this._gone.get(id)
    this._gone.delete(id)
    return sheet
  }

  /** The sheet to draw on: a stroke that was on its way is on it when it comes back. */
  drawn(id: string): DrawnSheet | null {
    const sheet = this.of(id)
    if (!sheet?.data) return null
    const { data } = sheet
    const write = (image: Uint8Array) => {
      const kept = this._keptAs(id, data)
      sheet.image = image
      if (kept) this._host.parts.amend(kept, image)
      return true
    }
    return { data, file: { read: () => sheet.image, write } }
  }

  /** What a friend changed on a sheet before they heard that it is deleted: it has that when it comes back. */
  edit(sheet: GoneSheet, op: ValueOp, next: unknown): void {
    if (op.kind === SPRITESET_MOVES_KIND) {
      const { spriteSetId, spriteId } = op.payload
      const moved = sheet.data && withMoves(sheet.data, new Map([[spriteId, next as PictureMovement | null]]))
      if (sheet.data && moved) this.putStep(spriteSetId, this._host.settled(spriteSetId, sheet.data, moved))
      return
    }
    if (op.kind !== SPRITESET_UPDATE_KIND || !isSheet(next) || !sheet.data) return
    const write = (bytes: Uint8Array) => {
      sheet.image = bytes
      return true
    }
    const { id } = op.payload.data
    const kept = this._keptAs(id, sheet.data)
    this._host.takeTheirPictures(op.payload, sheet.data, next, { read: () => sheet.image, write })
    sheet.data = this._host.settled(id, sheet.data, next)
    if (kept && sheet.image) this._host.parts.amend({ ...kept, sheet: { ...sheet.data, id } }, sheet.image)
  }

  /** Somebody drew on a step of a picture of a sheet that is gone. */
  putStep(id: string, data: SpriteSetData): boolean {
    const sheet = this.of(id)
    if (!sheet) return false
    const kept = this._keptAs(id, sheet.data)
    sheet.data = data
    if (kept && sheet.image) this._host.parts.amend({ ...kept, sheet: { ...data, id } }, sheet.image)
    return true
  }

  /**
   * The sheets of a map without those the project does not have: put on it by
   * one of the two in the moment the other deleted the sheet. When it comes
   * back, that map gets it too.
   */
  withoutGone(
    mapId: string,
    edited: readonly SpriteSetReference[],
    now: readonly SpriteSetReference[] = [],
  ): SpriteSetReference[] {
    const there = new Set(now.map(({ id }) => id))
    return edited.filter(({ id }) => {
      if (there.has(id) || this._host.isThere(id)) return true
      this._gone.get(id)?.onMaps.add(mapId)
      return false
    })
  }

  /** The sheets somebody deleted here. One that a friend sent back as it was is not among them. */
  toBringBack(): PartOf<'sheet'>[] {
    return this._host.parts.list('sheet').flatMap((part) => {
      const { id } = part.sheet
      if (this._host.isThere(id) && this._isKept(id, this._host.read(id))) return []
      const { data } = this._remembered(id) ?? {}
      return [data ? { ...part, sheet: { ...data, id } } : part]
    })
  }

  /** The picture of a sheet of {@link toBringBack}. */
  pictureOf(id: string): Uint8Array | null {
    return this._remembered(id)?.image ?? this._host.parts.pictureOf('sheet', id)
  }

  /**
   * `sheet` comes back from {@link toBringBack}, on `onMaps`. A friend may have put it
   * on more maps since; after a start of the app nothing else is known of it.
   */
  comesBack(sheet: SpriteSetData, image: Uint8Array, onMaps: readonly string[]): void {
    const gone = this._gone.get(sheet.id) ?? { by: 'us', onMaps: new Set<string>(), data: sheet, image }
    for (const mapId of onMaps) gone.onMaps.add(mapId)
    this._gone.set(sheet.id, gone)
  }

  /** `part` is in the game again. An older one of the same id stays in the list. */
  cameBack({ sheet }: PartOf<'sheet'>): void {
    if (isSameValue(this._host.parts.find('sheet', sheet.id)?.sheet, sheet)) this._host.parts.drop('sheet', sheet.id)
  }

  /** Whether `sheet` is the one in the list of what was deleted. */
  private _isKept(id: string, sheet: ReadSheet): boolean {
    const { parts } = this._host
    return isSameSheet(id, sheet, { data: parts.find('sheet', id)?.sheet, image: parts.pictureOf('sheet', id) })
  }

  /** `sheet` is about to go. Another one that had its id was deleted before: it needs one of its own to stay in the list. */
  private _keepOlderBeside(id: string, sheet: ReadSheet): void {
    const { parts } = this._host
    const older = parts.find('sheet', id)
    if (older && !this._isKept(id, sheet)) parts.rename(older, { ...older, sheet: this._host.beside(older.sheet) })
  }

  /** A sheet that is gone, as a friend remembers it too: that one has to come back, or the two would differ. */
  private _remembered(id: string): GoneSheet | null {
    const sheet = this.of(id)
    return sheet?.data && sheet.image ? sheet : null
  }

  /** The sheet as it is in the list of what was deleted. Another one of the same id can be there, from an earlier delete. */
  private _keptAs(id: string, data: SpriteSetData | undefined): PartOf<'sheet'> | null {
    const kept = this._host.parts.find('sheet', id)
    return kept && isSameValue(kept.sheet, { ...data, id }) ? kept : null
  }
}
