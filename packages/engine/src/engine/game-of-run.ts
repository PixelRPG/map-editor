import type { GameMarks, Lacks } from '../play-line/game-marks.ts'
import { type ProjectWord, projectWordIn, type SheetWord, sheetWordIn } from '../play-line/game-words.ts'
import { asksForPicture, drawnSheetMark, gameMark, mapMark, pictureMark, sheetMark } from '../play-line/marks.ts'
import { EDIT_KIND, type EditWord, PROJECT_KIND, SHEET_KIND, WHOLE_MAP } from '../play-line/messages.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { LineMessage } from '../sync/device-line.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import { ChangedSheets, pictureText } from './changed-sheets.ts'
import type { RecordEdit } from './project-of-run.ts'
import type { ProjectLoader } from './project-loader.ts'

export interface GameOfRunHost {
  readonly loader: ProjectLoader
  project(): GameProjectResource | null
  isRunOn(): boolean
  /** The pictures of this sheet are others now, and whatever shows one is drawn anew. */
  drawAgain(spriteSetId: string): void
  /** Somebody drew on a picture that is larger than the others wait for. */
  tooLarge(): void
}

/**
 * Keeps the game of a run the same on every device while it is built: the project as the run
 * plays it, its maps and its sheets. The leader tells each change as it is made. Whoever
 * comes later, or was away, finds by the marks of a scene what is another one there, and gets that.
 */
export class GameOfRun {
  /** The sheets that were changed in the run: no map may name them, and a figure looks like one. */
  private readonly sheets: ChangedSheets
  /** The marks of the pictures that came from the leader. */
  private readonly brought = new WeakMap<SpriteSetResource, string>()

  constructor(private readonly host: GameOfRunHost) {
    this.sheets = new ChangedSheets({
      before: (id) => this.host.project()?.spriteSets.get(id)?.data,
      pictureOf: (id) => this.host.loader.pictureOf(id),
      tooLarge: () => this.host.tooLarge(),
    })
  }

  get id(): string {
    return this.host.loader.runProject?.id ?? ''
  }

  // ───────────────────────────────────────────────── whoever leads

  /** What it takes for a scene on that map with the friends who live on `homes`. What is not at hand here nobody needs. */
  marks(mapId: string, homes: readonly string[]): GameMarks {
    const maps = [mapId, ...homes]
    const ofMaps = maps.flatMap((id) => this.host.loader.mapNow(id)?.spriteSets?.map((sheet) => sheet.id) ?? [])
    const sheets = [...new Set([...ofMaps, ...this.sheets.ids])]
    return this.marksOf(maps, sheets, (id) => this.sheets.pictureNow(id)?.mark ?? null)
  }

  bring({ game, maps, sheets }: Lacks): LineMessage[] {
    const { loader } = this.host
    const whole = game ? loader.runProject : null
    const project: LineMessage[] = whole ? [{ kind: PROJECT_KIND, payload: { whole } satisfies ProjectWord }] : []
    // A map is drawn from the sheets that are there.
    const pictures = sheets.flatMap((id) => this.sheetWord(id) ?? [])
    const grounds = maps.flatMap((mapId): LineMessage[] => {
      const payload = loader.copyOf(mapId)
      if (!payload) return []
      return [{ kind: EDIT_KIND, payload: { mapId, kind: WHOLE_MAP, payload, direction: 'apply' } satisfies EditWord }]
    })
    return [...project, ...pictures, ...grounds]
  }

  projectChanged(edits: readonly RecordEdit[]): LineMessage {
    return { kind: PROJECT_KIND, payload: { edits } satisfies ProjectWord }
  }

  /** Somebody changed a sheet or drew on it, and `latest` says what it is now. {@link nextSheet} tells the others. */
  sheetChanged(id: string, latest: () => SpriteSetData | undefined): void {
    if (!this.host.isRunOn()) this.sheets.clear()
    else if (latest()) this.sheets.note(id, latest)
  }

  /** What the others have to hear now of a sheet that was changed, if anything ({@link ChangedSheets.next}). */
  nextSheet(nowMs: number): LineMessage | null {
    const payload = this.sheets.next(nowMs)
    return payload && { kind: SHEET_KIND, payload }
  }

  private sheetWord(id: string): LineMessage | null {
    const data = this.sheetNow(id)
    if (!data) return null
    const changed = this.sheets.pictureNow(id)
    const picture = changed ? changed.text : pictureText(this.host.loader.pictureOf(id))
    return { kind: SHEET_KIND, payload: { id, data, ...(picture !== null && { picture }) } satisfies SheetWord }
  }

  // ───────────────────────────────────────────────── whoever plays along

  /** What there is here of `needs`, with the maps at hand. */
  async prepare({ maps, sheets }: GameMarks): Promise<GameMarks> {
    const ids = Object.keys(maps)
    await this.host.loader.prepareMaps(ids)
    return this.marksOf(ids, Object.keys(sheets), (id) => (asksForPicture(sheets[id]) ? this.broughtMark(id) : null))
  }

  private broughtMark(id: string): string {
    const sheet = this.host.project()?.spriteSets.get(id)
    return (sheet && this.brought.get(sheet)) ?? 'none'
  }

  /** What makes no sense is passed over: the marks of the next scene say that it is missing. */
  take({ kind, payload }: LineMessage): void | Promise<void> {
    const { loader } = this.host
    if (kind === SHEET_KIND) {
      const sheet = sheetWordIn(payload)
      return sheet ? this.takeSheet(sheet) : undefined
    }
    const word = projectWordIn(payload)
    if (!word) return
    if ('whole' in word) loader.takeLedProject(word.whole)
    else loader.takeLedEdits(word.edits)
  }

  private async takeSheet({ id, data, picture }: SheetWord): Promise<void> {
    const resource = this.host.project()
    const now = data ?? resource?.spriteSets.get(id)?.data
    // Somebody drew on a sheet there is none of here: the marks of the next scene bring all of it.
    if (!resource || !now) return
    await resource.takeSheet(id, now, picture === undefined ? null : `data:image/png;base64,${picture}`)
    const sheet = resource.spriteSets.get(id)
    if (sheet && picture !== undefined) this.brought.set(sheet, pictureMark(picture))
    if (resource === this.host.project()) this.host.drawAgain(id)
  }

  private marksOf(
    mapIds: readonly string[],
    sheetIds: readonly string[],
    pictureOf: (sheetId: string) => string | null,
  ): GameMarks {
    const { loader } = this.host
    const project = loader.runProject
    const marked = <T>(
      ids: readonly string[],
      now: (id: string) => T | undefined,
      mark: (value: T, id: string) => string,
    ) =>
      Object.fromEntries(
        ids.flatMap((id) => {
          const value = now(id)
          return value === undefined ? [] : [[id, mark(value, id)]]
        }),
      )
    return {
      game: project ? gameMark(project) : 'none',
      maps: marked(mapIds, (id) => loader.mapNow(id), mapMark),
      sheets: marked(
        sheetIds,
        (id) => this.sheetNow(id),
        (sheet, id) => drawnSheetMark(sheetMark(sheet), pictureOf(id)),
      ),
    }
  }

  private sheetNow(id: string): SpriteSetData | undefined {
    return this.sheets.now(id) ?? this.host.project()?.spriteSets.get(id)?.data
  }
}
