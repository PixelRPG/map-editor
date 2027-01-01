import {
  AS_PICTURE,
  boxAround,
  type ChangedPixel,
  cellsOfStep,
  drawnOnStep,
  middleColumn,
  movedAcross,
  packedChange,
  type Picture,
  type PixelChange,
  PixelHistory,
  type Size,
  type StepPixels,
  stepPixelsOf,
  unpackedChange,
} from '@pixelrpg/drawing'
import {
  createSpriteSetPixelsOp,
  editNameOf,
  isOwnMovement,
  isSmallEnough,
  isStepPixels,
  movementOf,
  type OwnMovementStep,
  PICTURE_STEP,
  pieceOfSprite,
  type SpriteSetData,
  type SpriteSetPixelsOp,
  withMoves,
} from '@pixelrpg/engine'

import type { OtherStep, PicturePlace, PiecePlace } from './picture-edits.ts'
import type { ProjectOpSender } from './project-store-broadcast.ts'

/** What {@link StepEdits} needs of the open game. */
export interface StepEditsHost {
  /** The sheet as it is now, also one that was deleted and can come back. */
  sheet(id: string): SpriteSetData | null
  /** Store it with other pixels in a step. Answers whether that worked; if not, it was said. */
  put(id: string, data: SpriteSetData): boolean
  read(place: PicturePlace | PiecePlace): Picture | null
  /** A stroke is in one row with those on the picture. */
  addStep(place: PicturePlace | PiecePlace, step: OtherStep): void
  out(): ProjectOpSender | null
}

/** One step of one picture; `spriteId` is the picture's first tile. */
interface StepPlace extends PicturePlace {
  readonly step: string
}

interface Known extends StepPlace {
  history: PixelHistory
  /** What was drawn in it when it went: a stroke that comes late goes in here, and an Undo brings all of it back. */
  gone: StepPixels | null
}

/** How the history of a step travels, in one list with those of pictures (`ProjectSnapshot.drawn`). */
interface StepCopy extends StepPlace {
  readonly history: unknown
  readonly gone: StepPixels | null
}

/**
 * Drawing on the steps of a picture that moves, pixel by pixel, as `PictureEdits` does on the picture: one stroke is
 * one edit with one Undo, and two people who draw on one step both keep their pixels. What a step has of its own is
 * in the file of the sheet and not in its picture, and is changed here and nowhere else: whoever gives a sheet back
 * as it was a moment ago takes no stroke away ({@link settled}).
 */
export class StepEdits {
  private readonly known = new Map<string, Known>()

  constructor(private readonly host: StepEditsHost) {}

  /** Draw on a step. Answers the name of the edit, `null` when nothing looks different or it could not be stored. */
  change(place: PicturePlace | PiecePlace, step: string, { cells }: PixelChange): string | null {
    const at = { spriteSetId: place.spriteSetId, spriteId: firstOf(place), step }
    const picture = step === PICTURE_STEP || !this.stepAt(at) ? null : this.host.read(place)
    if (!picture || !isSmallEnough(picture)) return null
    const change = movedAcross({ cells: drawnOnStep(picture, cells) }, -middleColumn(picture))
    const { history } = this.of(at)
    const [edit, turn] = [editNameOf({}), history.nextTurn]
    if (this.draw(at, (under) => history.record({ edit, turn, change }, under)) !== 'stored') {
      history.forget(edit)
      return null
    }
    this.host.addStep(place, {
      canSwitch: () => !!this.stepAt(at) && !!this.known.get(keyOf(at))?.history.has(edit),
      switch: (isOn) => {
        const isStored = this.switch(at, edit, isOn) !== 'failed'
        // The friends have to hear of it all the same, or a stroke of theirs would lie on another one.
        this.send({ ...at, edit, isOn })
        return isStored
      },
    })
    this.send({ ...at, edit, turn, pixels: packedChange(change) })
    return edit
  }

  /** What a friend drew on a step or undid. Nothing in it can be trusted. */
  receive({ payload }: SpriteSetPixelsOp): void {
    const { spriteSetId, spriteId, step, edit, turn, isOn, pixels } = payload
    const sheet = this.host.sheet(spriteSetId)
    if (!sheet || typeof step !== 'string' || typeof edit !== 'string' || step === PICTURE_STEP) return
    const at = { spriteSetId, spriteId, step }
    if (!this.pixelsOf(at)) return
    if (typeof isOn === 'boolean') {
      this.switch(at, edit, isOn)
      return
    }
    const size = sizeOf(sheet, spriteId)
    const change = isSmallEnough(size) ? unpackedChange(pixels, boxAround(size), AS_PICTURE) : null
    if (!change || !Number.isSafeInteger(turn) || (turn as number) < 0) {
      console.warn('[StepEdits] left out an edit of a step that cannot be used:', spriteSetId, spriteId)
      return
    }
    const { history } = this.of(at)
    this.draw(at, (under) => history.record({ edit, turn: turn as number, change }, under))
  }

  /**
   * `next` is about to take the place of `before`. What is drawn in a step stays as it is here: of one that stays,
   * and of one that was gone and is back. Answers the sheet to store.
   */
  settled(spriteSetId: string, before: SpriteSetData, next: SpriteSetData): SpriteSetData {
    const [was, will] = [before, next].map((sheet) => stepsIn(spriteSetId, sheet))
    for (const [key, { at, step }] of was) {
      if (!will.has(key)) this.of(at).gone = pixelsIn(step)
    }
    const drawn = new Map<string, StepPixels>()
    for (const [key, { step }] of will) {
      const known = this.known.get(key)
      const there = was.get(key)?.step ?? known?.gone
      if (there && there !== step) drawn.set(key, pixelsIn(there))
      if (known) known.gone = null
    }
    if (drawn.size === 0) return next
    const sprites = next.sprites.map((sprite) => {
      const { id: spriteId, moves } = sprite
      if (!isOwnMovement(moves)) return sprite
      const steps = moves.steps.map((step) => {
        const pixels = drawn.get(keyOf({ spriteSetId, spriteId, step: step.id }))
        return pixels ? { id: step.id, duration: step.duration, ...pixels } : step
      })
      return { ...sprite, moves: { ...moves, steps } }
    })
    return { ...next, sprites }
  }

  /** Who drew what, for somebody who joins or for a sheet that goes back to the friends. */
  copy(of?: string): readonly StepCopy[] {
    return [...this.known.values()].flatMap(({ history, gone, ...at }) => {
      const copy = history.copy()
      return (of === undefined || of === at.spriteSetId) && (copy || gone) ? [{ ...at, history: copy, gone }] : []
    })
  }

  /** The other side of {@link copy}, one entry of it. */
  takeOver(entry: unknown): void {
    const { spriteSetId, spriteId, step, history, gone } = (entry ?? {}) as Partial<StepCopy>
    const sheet = typeof spriteSetId === 'string' ? this.host.sheet(spriteSetId) : null
    if (!sheet || typeof spriteSetId !== 'string' || typeof spriteId !== 'number' || typeof step !== 'string') return
    const at = { spriteSetId, spriteId, step }
    const size = sizeOf(sheet, spriteId)
    if (!isSmallEnough(size)) return
    const known = history && PixelHistory.of(history, boxAround(size), AS_PICTURE)
    // Written anew, so that nothing is kept that is no pixel.
    const left = isStepPixels(gone) ? stepPixelsOf(cellsOfStep(gone, size), size) : null
    this.known.set(keyOf(at), { ...at, history: known || new PixelHistory(), gone: this.stepAt(at) ? null : left })
    // The files were read before the copy was made: an edit from between the two is in the copy alone.
    if (known) this.draw(at, () => known.shown())
  }

  clear(): void {
    this.known.clear()
  }

  /** The sheet, or some of its places, have other pictures now. */
  forget(spriteSetId: string, spriteIds?: readonly number[]): void {
    for (const [key, at] of [...this.known]) {
      if (at.spriteSetId === spriteSetId && (!spriteIds || spriteIds.includes(at.spriteId))) this.known.delete(key)
    }
  }

  private switch(at: StepPlace, edit: string, isOn: boolean) {
    return this.draw(at, () => this.of(at).history.switch(edit, isOn))
  }

  /**
   * Put what `edit` answers into the step, or into what is kept of it while it is gone. Its columns count from the
   * middle, as in a history.
   */
  private draw(at: StepPlace, edit: (under: Under) => PixelChange): 'stored' | 'same' | 'failed' {
    const [sheet, pixels] = [this.host.sheet(at.spriteSetId), this.pixelsOf(at)]
    if (!sheet || !pixels) return 'failed'
    const size = sizeOf(sheet, at.spriteId)
    const middle = middleColumn(size)
    const cells = new Map(cellsOfStep(pixels, size).map((cell) => [placeOf(cell), cell]))
    const changed = movedAcross(
      edit((x, y) => {
        const cell = cells.get(placeOf([x + middle, y, null]))
        return cell ? cell[2] : AS_PICTURE
      }),
      middle,
    )
    if (changed.cells.length === 0) return 'same'
    for (const cell of changed.cells) cells.set(placeOf(cell), cell)
    const next = stepPixelsOf([...cells.values()], size)
    const moves = movementOf(sheet, at.spriteId)
    if (!isOwnMovement(moves) || !this.stepAt(at)) {
      this.of(at).gone = next
      return 'stored'
    }
    const steps = moves.steps.map((step) =>
      step.id === at.step ? { id: step.id, duration: step.duration, ...next } : step,
    )
    return this.host.put(at.spriteSetId, withMoves(sheet, new Map([[at.spriteId, { ...moves, steps }]])))
      ? 'stored'
      : 'failed'
  }

  /** What is drawn in it, `null` for a step nobody here ever had. */
  private pixelsOf(at: StepPlace): StepPixels | null {
    return this.stepAt(at) ?? this.known.get(keyOf(at))?.gone ?? null
  }

  private stepAt({ spriteSetId, spriteId, step }: StepPlace): OwnMovementStep | undefined {
    const sheet = this.host.sheet(spriteSetId)
    const moves = movementOf(sheet ?? undefined, spriteId)
    return isOwnMovement(moves) ? moves.steps.find(({ id }) => id === step) : undefined
  }

  private of(at: StepPlace): Known {
    const key = keyOf(at)
    const known = this.known.get(key) ?? { ...at, history: new PixelHistory(), gone: null }
    this.known.set(key, known)
    return known
  }

  private send(payload: SpriteSetPixelsOp['payload']): void {
    this.host.out()?.sendProjectOp((stamp) => createSpriteSetPixelsOp({ ...stamp, ...payload }))
  }
}

type Under = (x: number, y: number) => ChangedPixel[2]

const placeOf = ([x, y]: ChangedPixel): string => `${x},${y}`

const keyOf = ({ spriteSetId, spriteId, step }: StepPlace): string => `${spriteId} ${step} ${spriteSetId}`

const firstOf = (place: PicturePlace | PiecePlace): number =>
  'spriteIds' in place ? place.spriteIds[0] : place.spriteId

const pixelsIn = ({ x, y, colours, rows }: StepPixels): StepPixels => (rows ? { x, y, colours, rows } : {})

/** How large the picture is that begins with this tile. */
function sizeOf(sheet: SpriteSetData, spriteId: number): Size {
  const { columns = 1, rows = 1 } = pieceOfSprite(sheet, spriteId)?.piece ?? {}
  return { width: columns * sheet.spriteWidth, height: rows * sheet.spriteHeight }
}

function stepsIn(spriteSetId: string, { sprites }: SpriteSetData) {
  return new Map(
    sprites.flatMap(({ id: spriteId, moves }) =>
      isOwnMovement(moves)
        ? moves.steps.map((step) => {
            const at = { spriteSetId, spriteId, step: step.id }
            return [keyOf(at), { at, step }] as const
          })
        : [],
    ),
  )
}
