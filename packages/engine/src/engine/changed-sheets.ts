import { MAX_PICTURE_LENGTH, type SheetWord } from '../play-line/game-words.ts'
import { pictureMark, sheetMark } from '../play-line/marks.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { bytesToBase64 } from '../utils/base64.ts'

/** At most two in a second, or a child who draws would fill the line. */
export const SHEET_GAP_MS = 500

export interface ChangedSheetsHost {
  /** The sheet as the run has had it until now. */
  before(id: string): SpriteSetData | undefined
  /** The file of its picture. */
  pictureOf(id: string): Uint8Array | null
  /** A picture is larger than a run waits for, and stays here. */
  tooLarge(): void
}

interface Picture {
  /** A PNG as base64; `null` = there is none, or a larger one than crosses. */
  readonly text: string | null
  readonly mark: string | null
  readonly isTooLarge: boolean
}

interface ChangedSheet {
  /** It can change while its picture is read, so it is asked each time. */
  latest: () => SpriteSetData | undefined
  /** Read once after each change. */
  picture: Picture | null
  /** What those who are in the run have of it. */
  toldData: string | null
  toldPicture: string | null
}

/**
 * The sheets somebody changed in the run, and what of them still has to be told. Strokes
 * that come quickly are told together, as the sheet is by then, and the last one always is.
 */
export class ChangedSheets {
  private readonly sheets = new Map<string, ChangedSheet>()
  /** The one that has waited longest first. */
  private readonly waiting = new Set<string>()
  private lastMs = Number.NEGATIVE_INFINITY

  constructor(private readonly host: ChangedSheetsHost) {}

  get ids(): readonly string[] {
    return [...this.sheets.keys()]
  }

  note(id: string, latest: () => SpriteSetData | undefined): void {
    const known = this.sheets.get(id)
    if (known) Object.assign(known, { latest, picture: null })
    else {
      const before = this.host.before(id)
      this.sheets.set(id, { latest, picture: null, toldData: before ? sheetMark(before) : null, toldPicture: null })
    }
    this.waiting.add(id)
  }

  clear(): void {
    this.sheets.clear()
    this.waiting.clear()
  }

  now(id: string): SpriteSetData | undefined {
    return this.sheets.get(id)?.latest()
  }

  /** The picture of a changed sheet, as it is told; `undefined` = nobody changed it. */
  pictureNow(id: string): Pick<Picture, 'text' | 'mark'> | undefined {
    const sheet = this.sheets.get(id)
    return sheet && this.pictureIn(id, sheet)
  }

  /** What is to be told now, if anything: of one sheet, and only what is another one on it. */
  next(nowMs: number): SheetWord | null {
    if (nowMs - this.lastMs < SHEET_GAP_MS) return null
    for (const id of this.waiting) {
      this.waiting.delete(id)
      const word = this.wordOf(id)
      if (!word) continue
      this.lastMs = nowMs
      return word
    }
    return null
  }

  private wordOf(id: string): SheetWord | null {
    const sheet = this.sheets.get(id)
    const data = sheet?.latest()
    if (!sheet || !data) return null
    const { text, mark, isTooLarge } = this.pictureIn(id, sheet)
    if (isTooLarge) this.host.tooLarge()
    const dataMark = sheetMark(data)
    const isOtherData = dataMark !== sheet.toldData
    const isOtherPicture = mark !== null && mark !== sheet.toldPicture
    if (!isOtherData && !isOtherPicture) return null
    Object.assign(sheet, { toldData: dataMark, toldPicture: mark ?? sheet.toldPicture })
    return { id, ...(isOtherData && { data }), ...(isOtherPicture && text !== null && { picture: text }) }
  }

  private pictureIn(id: string, sheet: ChangedSheet): Picture {
    sheet.picture ??= readPicture(this.host.pictureOf(id))
    return sheet.picture
  }
}

const NO_PICTURE: Picture = { text: null, mark: null, isTooLarge: false }

function readPicture(bytes: Uint8Array | null): Picture {
  if (!bytes || bytes.length === 0) return NO_PICTURE
  const text = pictureText(bytes)
  return text === null ? { ...NO_PICTURE, isTooLarge: true } : { text, mark: pictureMark(text), isTooLarge: false }
}

/** As it crosses; `null` = there is none, or a larger one than a run waits for. */
export function pictureText(bytes: Uint8Array | null): string | null {
  // Three bytes are four letters.
  if (!bytes || bytes.length === 0 || Math.ceil(bytes.length / 3) * 4 > MAX_PICTURE_LENGTH) return null
  return bytesToBase64(bytes)
}
