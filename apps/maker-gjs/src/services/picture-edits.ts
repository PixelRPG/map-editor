import {
  createSpriteSetPixelsOp,
  editNameOf,
  isStepStroke,
  type SpriteSetData,
  type SpriteSetPixelsOp,
} from '@pixelrpg/engine'
import {
  type Along,
  boxAround,
  changeAlong,
  type ChangedPixel,
  changesByTile,
  colourAt,
  joinedPicture,
  middleColumn,
  movedAcross,
  type OwnStep,
  OwnSteps,
  packedChange,
  type Picture,
  type PixelChange,
  PixelHistory,
  type Size,
  unpackedChange,
} from '@pixelrpg/drawing'

import type { ProjectOpSender } from './project-store-broadcast.ts'
import type { ProjectStoreEvents } from './project-store-events.ts'
import type { ProjectStoreIo } from './project-store-persistence.ts'
import type { PictureFile } from './sheet-edits.ts'
import { StepEdits } from './step-edits.ts'
import type { TypedEmitter } from './typed-emitter.ts'

/** One picture of one sheet. */
export interface PicturePlace {
  readonly spriteSetId: string
  readonly spriteId: number
}

/** One picture made of several tiles of a sheet, row by row, wherever each of them is. */
export interface PiecePlace {
  readonly spriteSetId: string
  readonly spriteIds: readonly number[]
  /** How many of them are beside each other. */
  readonly columns: number
}

/**
 * One picture of a figure, and the others a stroke on it goes along into, see
 * {@link changeAlong}. It is one edit in all of them, and one Undo.
 */
export interface FigurePlace extends PicturePlace {
  readonly along: readonly { readonly spriteId: number; readonly how: Along }[]
}

export const tilesOf = (place: PicturePlace | PiecePlace): readonly number[] =>
  'spriteIds' in place ? place.spriteIds : [place.spriteId]

/** A sheet as it is now, with the file of its picture: one of the game, or one that was deleted and can come back. */
export interface DrawnSheet {
  readonly data: SpriteSetData
  readonly file: PictureFile
}

/** What {@link PictureEdits} needs of the open project. */
export interface PictureEditsHost {
  io(): Pick<ProjectStoreIo, 'editedPictures' | 'readPictures'>
  sheet(id: string): DrawnSheet | null
  /** The way out to the friends, `null` without a session. */
  out(): ProjectOpSender | null
  /** The picture of a sheet is about to be another one. */
  changing(spriteSetId: string): void
  /** The file of a sheet is another one now: whoever draws from it reads it again. */
  written(spriteSetId: string): void
  /** Store a sheet with other pixels in a step of a picture. Answers whether that worked. */
  putStep(spriteSetId: string, data: SpriteSetData): boolean
}

/** Another change of a picture than of its pixels, in one row with the strokes. */
export interface OtherStep {
  /** Whether it is as this step left it. What a friend changed since is theirs. */
  canSwitch(): boolean
  /** Take it back, or do it again. Answers whether it was stored. */
  switch(isOn: boolean): boolean
}

/** What was drawn on the pictures of one sheet. */
class Drawn {
  readonly histories = new Map<number, PixelHistory>()
  /** By the name of the edit, see {@link PictureEdits.addStep}. */
  readonly others = new Map<string, OtherStep>()
  readonly own = new OwnSteps(
    ({ edit, pictures }) =>
      this.others.get(edit)?.canSwitch() ?? pictures.every((id) => this.histories.get(id)?.has(edit)),
  )

  of(spriteId: number): PixelHistory {
    const history = this.histories.get(spriteId) ?? new PixelHistory()
    this.histories.set(spriteId, history)
    return history
  }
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
 *
 * A stroke over several tiles has one name in all of them: one Undo here, and
 * for the friends one op for each tile, all sent together.
 */
export class PictureEdits {
  private readonly drawn = new Map<string, Drawn>()
  /** Drawing on the steps of a picture that moves. */
  readonly steps: StepEdits

  constructor(
    private readonly host: PictureEditsHost,
    private readonly events: Pick<TypedEmitter<ProjectStoreEvents>, 'emit'>,
  ) {
    this.steps = new StepEdits({
      sheet: (id) => host.sheet(id)?.data ?? null,
      put: (id, data) => host.putStep(id, data),
      read: (place) => this.read(place),
      addStep: (place, step) => this.addStep(place, step),
      out: () => host.out(),
    })
  }

  /** The picture as it is now, `null` when it is not there or cannot be read. */
  read(place: PicturePlace | PiecePlace): Picture | null {
    const tiles = this.readTiles(place)
    return tiles && ('columns' in place ? joinedPicture(tiles, place.columns) : tiles[0])
  }

  /** The same for several of one sheet, whose file is read once. */
  readAll(places: readonly (PicturePlace | PiecePlace)[]): readonly Picture[] | null {
    if (places.length === 0) return []
    const ids = places.map(tilesOf)
    const tiles = this.readTiles({ spriteSetId: places[0].spriteSetId, spriteIds: ids.flat(), columns: 1 })
    if (!tiles) return null
    const begins = ids.map((_, at) => ids.slice(0, at).flat().length)
    return places.map((place, at) => {
      const own = tiles.slice(begins[at], begins[at] + ids[at].length)
      return 'columns' in place ? joinedPicture(own, place.columns) : own[0]
    })
  }

  /** The same, tile by tile. */
  readTiles(place: PicturePlace | PiecePlace): readonly Picture[] | null {
    const now = this.readSheet(place.spriteSetId)
    return now && this.host.io().readPictures(now.image, now.data, tilesOf(place))
  }

  /** The whole sheet as it is now, with the bytes of its file. */
  readSheet(id: string): { readonly data: SpriteSetData; readonly image: Uint8Array } | null {
    const sheet = this.host.sheet(id)
    const image = sheet?.file.read()
    return sheet && image ? { data: sheet.data, image } : null
  }

  /**
   * Give pixels of a picture other colours, counted from its top left. Answers
   * the name of the edit, `null` when nothing changed or it could not be stored.
   */
  change(place: PicturePlace | PiecePlace | FigurePlace, change: PixelChange): string | null {
    const { spriteSetId } = place
    const sheet = this.host.sheet(spriteSetId)
    if (!sheet || !tilesOf(place).every((id) => hasPicture(sheet.data, id))) return null
    const changes = changesOf(place, change, sheet.data)
    if ('along' in place) {
      const along = this.changesAlong(place, change, sheet.data)
      if (!along) {
        this.sayNotSaved()
        return null
      }
      for (const [spriteId, cells] of along) changes.set(spriteId, cells)
    }
    return this.record(spriteSetId, sheet, changes)
  }

  /** The same for several pictures of a sheet, by their number: one edit with one Undo for all of them. */
  changeAll(spriteSetId: string, all: ReadonlyMap<number, PixelChange>): string | null {
    const sheet = this.host.sheet(spriteSetId)
    if (!sheet || ![...all.keys()].every((id) => hasPicture(sheet.data, id))) return null
    const changed = [...all].filter(([, { cells }]) => cells.length > 0)
    return this.record(
      spriteSetId,
      sheet,
      new Map(changed.map(([id, change]) => [id, movedAcross(change, -middleColumn(sizeOf(sheet.data)))])),
    )
  }

  /** `changes` are counted as a history counts them. */
  private record(spriteSetId: string, sheet: DrawnSheet, changes: ReadonlyMap<number, PixelChange>): string | null {
    const pictures = [...changes.keys()]
    const drawn = this.of(spriteSetId)
    const edit = editNameOf({})
    // One turn for all, or a friend's stroke could be above this one in one tile and below it in the next.
    const turn = Math.max(0, ...pictures.map((id) => drawn.of(id).nextTurn))
    const outcome = this.write(spriteSetId, sheet, pictures, (id, under) =>
      drawn.of(id).record({ edit, turn, change: changes.get(id) ?? NOTHING }, under),
    )
    if (outcome !== 'written') {
      for (const id of pictures) drawn.of(id).forget(edit)
      if (outcome === 'failed') this.sayNotSaved()
      return null
    }
    drawn.own.add({ edit, pictures })
    for (const [spriteId, cells] of changes) {
      this.send({ spriteSetId, spriteId, edit, turn, pixels: packedChange(cells) })
    }
    return edit
  }

  /** What the stroke is for the other pictures of the figure; those it does not reach are not named. `null`: the file cannot be read. */
  private changesAlong(
    { spriteSetId, spriteId, along }: FigurePlace,
    change: PixelChange,
    data: SpriteSetData,
  ): Map<number, PixelChange> | null {
    const others = along.filter((other) => other.spriteId !== spriteId && hasPicture(data, other.spriteId))
    const pictures = this.readTiles({
      spriteSetId,
      spriteIds: [spriteId, ...others.map((other) => other.spriteId)],
      columns: 1,
    })
    if (!pictures) return null
    const [standing, ...now] = pictures
    const there = others.map((other, at) => ({
      spriteId: other.spriteId,
      change: changeAlong(change, other.how, standing, now[at]).change,
    }))
    return new Map(
      there
        .filter(({ change }) => change.cells.length > 0)
        .map((one) => [one.spriteId, movedAcross(one.change, -middleColumn(sizeOf(data)))]),
    )
  }

  /** Something else about the picture was changed, and the Undo of its strokes takes it back in its turn. */
  addStep(place: PicturePlace | PiecePlace, step: OtherStep): void {
    const drawn = this.of(place.spriteSetId)
    const edit = editNameOf({})
    drawn.others.set(edit, step)
    drawn.own.add({ edit, pictures: tilesOf(place) })
  }

  canUndo(place: PicturePlace | PiecePlace): boolean {
    return this.drawn.get(place.spriteSetId)?.own.canUndo(tilesOf(place)) ?? false
  }

  canRedo(place: PicturePlace | PiecePlace): boolean {
    return this.drawn.get(place.spriteSetId)?.own.canRedo(tilesOf(place)) ?? false
  }

  /** Take back the last own edit of the picture, in all the tiles it is in. Answers whether there was one. */
  undo(place: PicturePlace | PiecePlace): boolean {
    return this.switchOwn(place, (own) => own.undo(tilesOf(place)), false)
  }

  redo(place: PicturePlace | PiecePlace): boolean {
    return this.switchOwn(place, (own) => own.redo(tilesOf(place)), true)
  }

  /** What a friend drew or undid. Nothing in it can be trusted. */
  receive(op: SpriteSetPixelsOp): void {
    if (isStepStroke(op)) {
      this.steps.receive(op)
      return
    }
    const { payload } = op
    const { spriteSetId, spriteId, edit, turn, isOn, pixels } = payload
    if (!Number.isSafeInteger(spriteId) || typeof edit !== 'string') return
    const sheet = this.host.sheet(spriteSetId)
    if (!sheet || !hasPicture(sheet.data, spriteId)) return
    if (typeof isOn === 'boolean') {
      const history = this.drawn.get(spriteSetId)?.histories.get(spriteId)
      if (history) this.keep(spriteSetId, sheet, [spriteId], () => history.switch(edit, isOn))
      return
    }
    const change = unpackedChange(pixels, boxAround(sizeOf(sheet.data)))
    if (!change || !Number.isSafeInteger(turn) || (turn as number) < 0) {
      console.warn('[PictureEdits] left out an edit of a picture that cannot be used:', spriteSetId, spriteId)
      return
    }
    const history = this.of(spriteSetId).of(spriteId)
    this.keep(spriteSetId, sheet, [spriteId], (_id, under) =>
      history.record({ edit, turn: turn as number, change }, under),
    )
  }

  /** Who drew what, for somebody who joins or for a sheet that goes back to the friends. `null` when nobody has drawn. */
  copy(of?: string): readonly DrawnCopy[] | null {
    const pictures = [...this.drawn].flatMap(([spriteSetId, { histories }]) =>
      of === undefined || of === spriteSetId
        ? [...histories].flatMap(([spriteId, history]) => {
            const copy = history.copy()
            return copy ? [{ spriteSetId, spriteId, history: copy }] : []
          })
        : [],
    )
    const all = [...pictures, ...this.steps.copy(of)]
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
      if (entry?.step !== undefined) {
        this.steps.takeOver(entry)
        continue
      }
      const sheet = this.host.sheet(spriteSetId)
      if (!sheet || spriteId === undefined || !hasPicture(sheet.data, spriteId)) continue
      const known = PixelHistory.of(history, boxAround(sizeOf(sheet.data)))
      if (!known) {
        console.warn('[PictureEdits] left out a history that cannot be used:', spriteSetId, spriteId)
        continue
      }
      const drawn = this.of(spriteSetId)
      drawn.own.forget([spriteId])
      drawn.histories.set(spriteId, known)
      this.keep(spriteSetId, sheet, [spriteId], () => known.shown())
    }
  }

  /** Another game is open, or none. */
  clear(): void {
    this.drawn.clear()
    this.steps.clear()
  }

  /** The sheet, or some of its places, have other pictures now: what was drawn there before says nothing about them. */
  forget(spriteSetId: string, spriteIds?: readonly number[]): void {
    this.steps.forget(spriteSetId, spriteIds)
    const drawn = this.drawn.get(spriteSetId)
    if (!spriteIds) this.drawn.delete(spriteSetId)
    else {
      drawn?.own.forget(spriteIds)
      for (const id of spriteIds) drawn?.histories.delete(id)
    }
  }

  private of(spriteSetId: string): Drawn {
    const drawn = this.drawn.get(spriteSetId) ?? new Drawn()
    this.drawn.set(spriteSetId, drawn)
    return drawn
  }

  private switchOwn(
    { spriteSetId }: PicturePlace | PiecePlace,
    next: (own: OwnSteps) => OwnStep | null,
    isOn: boolean,
  ): boolean {
    const [sheet, drawn] = [this.host.sheet(spriteSetId), this.drawn.get(spriteSetId)]
    const step = sheet && drawn ? next(drawn.own) : null
    if (!sheet || !drawn || !step) return false
    const { edit, pictures } = step
    const other = drawn.others.get(edit)
    if (other) return other.switch(isOn)
    this.keep(spriteSetId, sheet, pictures, (id) => drawn.of(id).switch(edit, isOn))
    for (const spriteId of pictures) this.send({ spriteSetId, spriteId, edit, isOn })
    return true
  }

  /** An edit that counts whether it can be written or not: the friends have it. */
  private keep(...edit: Parameters<PictureEdits['write']>): void {
    if (this.write(...edit) === 'failed') this.sayNotSaved()
  }

  private sayNotSaved(): void {
    this.events.emit('notice', { kind: 'sprite-set-save-failed' })
  }

  /** Draw into the file of the sheet what `edit` answers for each of these pictures. `same`: nothing looks different. */
  private write(
    spriteSetId: string,
    { data, file }: DrawnSheet,
    pictures: readonly number[],
    edit: (spriteId: number, under: Under) => PixelChange,
  ): 'written' | 'same' | 'failed' {
    if (pictures.length === 0) return 'same'
    const image = file.read()
    const middle = middleColumn(sizeOf(data))
    let isSame = false
    const written =
      image &&
      this.host.io().editedPictures(image, data, pictures, (picture, id) => {
        const isInside = ([x, y]: ChangedPixel) => x >= 0 && y >= 0 && x < picture.width && y < picture.height
        const change = edit(id, (x, y) => (isInside([x + middle, y, null]) ? colourAt(picture, x + middle, y) : null))
        const cells = movedAcross(change, middle).cells.filter(isInside)
        isSame = (id === pictures[0] || isSame) && cells.length === 0
        return { cells }
      })
    if (isSame) return 'same'
    if (!written) return 'failed'
    this.events.emit('picture-changing', { spriteSetId, spriteIds: pictures })
    this.host.changing(spriteSetId)
    if (!file.write(written)) return 'failed'
    this.host.written(spriteSetId)
    return 'written'
  }

  private send(payload: SpriteSetPixelsOp['payload']): void {
    this.host.out()?.sendProjectOp((stamp) => createSpriteSetPixelsOp({ ...stamp, ...payload }))
  }
}

const NOTHING: PixelChange = { cells: [] }

type Under = (x: number, y: number) => ReturnType<typeof colourAt>

/** How large each tile is. Strokes are kept and sent for a tile, its columns counted from the middle. */
const sizeOf = ({ spriteWidth, spriteHeight }: SpriteSetData): Size => ({ width: spriteWidth, height: spriteHeight })

const hasPicture = ({ sprites }: SpriteSetData, id: number): boolean => sprites.some((sprite) => sprite.id === id)

/** A change by the number of the tile, its columns counted as a history counts them. */
function changesOf(
  place: PicturePlace | PiecePlace,
  change: PixelChange,
  data: SpriteSetData,
): Map<number, PixelChange> {
  const middle = -middleColumn(sizeOf(data))
  if (!('columns' in place)) return new Map([[place.spriteId, movedAcross(change, middle)]])
  const tiles = changesByTile(change, place.columns, sizeOf(data))
  return new Map([...tiles].map(([at, cells]) => [place.spriteIds[at], movedAcross(cells, middle)]))
}
