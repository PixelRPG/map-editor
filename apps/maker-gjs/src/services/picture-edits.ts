import { createSpriteSetPixelsOp, editNameOf, type SpriteSetData, type SpriteSetPixelsOp } from '@pixelrpg/engine'
import {
  type ChangedPixel,
  colourAt,
  OwnSteps,
  packedChange,
  type Picture,
  type PixelBox,
  type PixelChange,
  PixelHistory,
  unpackedChange,
} from '@pixelrpg/drawing'

import type { ProjectOpSender } from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import type { PictureFile } from './sheet-edits.ts'
import type { TypedEmitter } from './typed-emitter.ts'

/** One picture of one sheet. */
export interface PicturePlace {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** A sheet as it is now, with the file of its picture: one of the game, or one that was deleted and can come back. */
export interface DrawnSheet {
  readonly data: SpriteSetData
  readonly file: PictureFile
}

/** What {@link PictureEdits} needs of the open project. */
export interface PictureEditsHost {
  io(): Pick<ProjectStoreIo, 'editedPicture' | 'readPicture'>
  sheet(id: string): DrawnSheet | null
  /** The way out to the friends, `null` without a session. */
  out(): ProjectOpSender | null
  /** The file of a sheet is another one now: whoever draws from it reads it again. */
  written(place: PicturePlace): void
}

interface Drawn {
  readonly history: PixelHistory
  readonly own: OwnSteps
}

/** How the history of one picture travels, see `ProjectSnapshot.drawn`. */
interface DrawnCopy extends PicturePlace {
  readonly history: unknown
}

/**
 * Drawing on the pictures a sheet has, pixel by pixel: the one way in for the
 * drawing page, for a friend's strokes and for what the assistant proposes and
 * somebody takes.
 *
 * One stroke is one edit with one Undo. It is written into the file and goes to
 * the friends at once. {@link PixelHistory} says what a pixel shows when several
 * drew on it, so an undo here leaves alone what a friend drew. Who drew what is
 * known as long as the game is open; after that the picture is what it is.
 */
export class PictureEdits {
  private readonly drawn = new Map<string, Map<number, Drawn>>()

  constructor(
    private readonly host: PictureEditsHost,
    private readonly events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {}

  /** The picture as it is now, `null` when it is not there or cannot be read. */
  read({ spriteSetId, spriteId }: PicturePlace): Picture | null {
    const sheet = this.host.sheet(spriteSetId)
    const image = sheet?.file.read()
    return sheet && image ? this.host.io().readPicture(image, sheet.data, spriteId) : null
  }

  /**
   * Give pixels of a picture other colours, counted from its top left. Answers
   * the name of the edit, `null` when nothing changed or it could not be stored.
   */
  change(place: PicturePlace, change: PixelChange): string | null {
    const sheet = this.host.sheet(place.spriteSetId)
    if (!sheet || !hasPicture(sheet.data, place.spriteId)) return null
    const { history, own } = this.of(place)
    const edit = editNameOf({})
    const turn = history.nextTurn
    const centred = shifted(change, -middleOf(sheet.data))
    const outcome = this.write(place, sheet, (under) => history.record({ edit, turn, change: centred }, under))
    if (outcome !== 'written') {
      history.forget(edit)
      if (outcome === 'failed') this.sayNotSaved()
      return null
    }
    own.add(edit)
    this.send({ ...place, edit, turn, pixels: packedChange(centred) })
    return edit
  }

  canUndo(place: PicturePlace): boolean {
    return this.known(place)?.own.canUndo ?? false
  }

  canRedo(place: PicturePlace): boolean {
    return this.known(place)?.own.canRedo ?? false
  }

  /** Take back the last own edit of the picture. Answers whether there was one. */
  undo(place: PicturePlace): boolean {
    return this.switchOwn(place, this.known(place)?.own.undo() ?? null, false)
  }

  redo(place: PicturePlace): boolean {
    return this.switchOwn(place, this.known(place)?.own.redo() ?? null, true)
  }

  /** What a friend drew or undid. Nothing in it can be trusted. */
  receive({ payload }: SpriteSetPixelsOp): void {
    const { spriteSetId, spriteId, edit, turn, isOn, pixels } = payload
    if (!Number.isSafeInteger(spriteId) || typeof edit !== 'string') return
    const place = { spriteSetId, spriteId }
    const sheet = this.host.sheet(spriteSetId)
    if (!sheet || !hasPicture(sheet.data, spriteId)) return
    if (typeof isOn === 'boolean') {
      this.keep(place, sheet, () => this.known(place)?.history.switch(edit, isOn) ?? { cells: [] })
      return
    }
    const change = unpackedChange(pixels, boxOf(sheet.data))
    if (!change || !Number.isSafeInteger(turn) || (turn as number) < 0) {
      console.warn('[PictureEdits] left out an edit of a picture that cannot be used:', spriteSetId, spriteId)
      return
    }
    this.keep(place, sheet, (under) => this.of(place).history.record({ edit, turn: turn as number, change }, under))
  }

  /** Who drew what, for somebody who joins or for a sheet that goes back to the friends. `null` when nobody has drawn. */
  copy(of?: string): readonly DrawnCopy[] | null {
    const all = [...this.drawn].flatMap(([spriteSetId, pictures]) =>
      of === undefined || of === spriteSetId
        ? [...pictures].flatMap(([spriteId, { history }]) => {
            const copy = history.copy()
            return copy ? [{ spriteSetId, spriteId, history: copy }] : []
          })
        : [],
    )
    return all.length > 0 ? all : null
  }

  /**
   * The other side of {@link copy}, for the sheets of our game or only the one
   * called `of`. The files were read before the copy was made, so an edit from
   * between the two is in the copy alone: it is drawn here.
   */
  takeOver(copy: unknown, of?: string): void {
    if (!Array.isArray(copy)) return
    for (const entry of copy) {
      const { spriteSetId, spriteId, history } = (entry ?? {}) as Partial<DrawnCopy>
      if (typeof spriteSetId !== 'string' || (of !== undefined && of !== spriteSetId)) continue
      const sheet = this.host.sheet(spriteSetId)
      if (!sheet || spriteId === undefined || !hasPicture(sheet.data, spriteId)) continue
      const known = PixelHistory.of(history, boxOf(sheet.data))
      if (!known) {
        console.warn('[PictureEdits] left out a history that cannot be used:', spriteSetId, spriteId)
        continue
      }
      this.put({ spriteSetId, spriteId }, known)
      this.keep({ spriteSetId, spriteId }, sheet, () => known.shown())
    }
  }

  /** Another game is open, or none. */
  clear(): void {
    this.drawn.clear()
  }

  /** The sheet, or some of its places, have other pictures now: what was drawn there before says nothing about them. */
  forget(spriteSetId: string, spriteIds?: readonly number[]): void {
    if (!spriteIds) this.drawn.delete(spriteSetId)
    else for (const id of spriteIds) this.drawn.get(spriteSetId)?.delete(id)
  }

  private known({ spriteSetId, spriteId }: PicturePlace): Drawn | undefined {
    return this.drawn.get(spriteSetId)?.get(spriteId)
  }

  private of(place: PicturePlace): Drawn {
    return this.known(place) ?? this.put(place, new PixelHistory())
  }

  private put({ spriteSetId, spriteId }: PicturePlace, history: PixelHistory): Drawn {
    const drawn = { history, own: new OwnSteps(history) }
    const pictures = this.drawn.get(spriteSetId) ?? new Map<number, Drawn>()
    this.drawn.set(spriteSetId, pictures.set(spriteId, drawn))
    return drawn
  }

  private switchOwn(place: PicturePlace, edit: string | null, isOn: boolean): boolean {
    const sheet = this.host.sheet(place.spriteSetId)
    const history = this.known(place)?.history
    if (edit === null || !sheet || !history) return false
    this.keep(place, sheet, () => history.switch(edit, isOn))
    this.send({ ...place, edit, isOn })
    return true
  }

  /** An edit that counts whether it can be written or not: the friends have it. */
  private keep(...edit: Parameters<PictureEdits['write']>): void {
    if (this.write(...edit) === 'failed') this.sayNotSaved()
  }

  private sayNotSaved(): void {
    this.events.emit('notice', { kind: 'sprite-set-save-failed' })
  }

  /** Draw into the file of the sheet what `edit` answers. `same`: nothing looks different. */
  private write(
    place: PicturePlace,
    { data, file }: DrawnSheet,
    edit: (under: Under) => PixelChange,
  ): 'written' | 'same' | 'failed' {
    const image = file.read()
    const middle = middleOf(data)
    let isSame = false
    const written =
      image &&
      this.host.io().editedPicture(image, data, place.spriteId, (picture) => {
        const isInside = ([x, y]: ChangedPixel) => x >= 0 && y >= 0 && x < picture.width && y < picture.height
        const change = edit((x, y) => (isInside([x + middle, y, null]) ? colourAt(picture, x + middle, y) : null))
        const cells = shifted(change, middle).cells.filter(isInside)
        isSame = cells.length === 0
        return { cells }
      })
    if (isSame) return 'same'
    if (!written || !file.write(written)) return 'failed'
    this.host.written(place)
    return 'written'
  }

  private send(payload: SpriteSetPixelsOp['payload']): void {
    this.host.out()?.sendProjectOp((stamp) => createSpriteSetPixelsOp({ ...stamp, ...payload }))
  }
}

type Under = (x: number, y: number) => ReturnType<typeof colourAt>

/** The column that is 0 for a history. A cell gets wider by as much on both sides, so this one stays where it is. */
const middleOf = ({ spriteWidth }: SpriteSetData): number => Math.floor(spriteWidth / 2)

const boxOf = (data: SpriteSetData): PixelBox => ({
  left: -middleOf(data),
  top: 0,
  width: data.spriteWidth,
  height: data.spriteHeight,
})

const shifted = ({ cells }: PixelChange, by: number): PixelChange => ({
  cells: cells.map(([x, y, colour]): ChangedPixel => [x + by, y, colour]),
})

const hasPicture = ({ sprites }: SpriteSetData, id: number): boolean => sprites.some((sprite) => sprite.id === id)
