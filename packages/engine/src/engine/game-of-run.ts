import { bytesToBase64 } from '../utils/base64.ts'
import type { GameMarks, Lacks } from '../play-line/game-marks.ts'
import {
  MAX_PICTURE_LENGTH,
  type ProjectWord,
  projectWordIn,
  type SheetWord,
  sheetWordIn,
} from '../play-line/game-words.ts'
import { gameMark, mapMark, sheetMark } from '../play-line/marks.ts'
import { EDIT_KIND, type EditWord, PROJECT_KIND, SHEET_KIND, WHOLE_MAP } from '../play-line/messages.ts'
import type { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { LineMessage } from '../sync/device-line.ts'
import type { SpriteSetData } from '../types/data/index.ts'
import type { RecordEdit } from './project-of-run.ts'
import type { ProjectLoader } from './project-loader.ts'

export interface GameOfRunHost {
  readonly loader: ProjectLoader
  project(): GameProjectResource | null
  isRunOn(): boolean
  /** The pictures of these sheets are others now, and whatever shows one is drawn anew. */
  drawAgain(): void
}

/**
 * Keeps the game of a run the same on every device while it is built: the project as the run
 * plays it, its maps and its sheets. The leader tells each change as it is made. Whoever
 * comes later, or was away, finds by the marks of a scene what is another one there, and gets that.
 */
export class GameOfRun {
  /** The sheets that were changed in the run: no map may name them, and a figure looks like one. */
  private readonly sheets = new Map<string, () => SpriteSetData | undefined>()

  constructor(private readonly host: GameOfRunHost) {}

  get id(): string {
    return this.host.loader.runProject?.id ?? ''
  }

  // ───────────────────────────────────────────────── whoever leads

  /** What it takes for a scene on that map with the friends who live on `homes`. What is not at hand here nobody needs. */
  marks(mapId: string, homes: readonly string[]): GameMarks {
    const maps = [mapId, ...homes]
    const ofMaps = maps.flatMap((id) => this.host.loader.mapNow(id)?.spriteSets?.map((sheet) => sheet.id) ?? [])
    return this.marksOf(maps, [...new Set([...ofMaps, ...this.sheets.keys()])])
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

  /**
   * Somebody changed a sheet, and `latest` says what it is now. Answers what the others have to
   * hear at once: of one that is new, or has more pictures. Whatever else is on it waits for the next scene.
   */
  sheetChanged(id: string, latest: () => SpriteSetData | undefined): LineMessage | null {
    if (!this.host.isRunOn()) {
      this.sheets.clear()
      return null
    }
    const [now, shown] = [latest(), this.host.project()?.spriteSets.get(id)]
    if (!now) return null
    this.sheets.set(id, latest)
    const isMore = !shown || Object.keys(shown.sprites).length !== now.sprites.length
    return isMore ? this.sheetWord(id) : null
  }

  private sheetWord(id: string): LineMessage | null {
    const data = this.sheetNow(id)
    if (!data) return null
    const bytes = this.host.loader.pictureOf(id)
    const picture = bytes ? bytesToBase64(bytes) : ''
    const fits = picture !== '' && picture.length <= MAX_PICTURE_LENGTH
    return { kind: SHEET_KIND, payload: { id, data, ...(fits && { picture }) } satisfies SheetWord }
  }

  // ───────────────────────────────────────────────── whoever plays along

  /** What there is here of `needs`, with the maps at hand. */
  async prepare({ maps, sheets }: GameMarks): Promise<GameMarks> {
    const ids = Object.keys(maps)
    await this.host.loader.prepareMaps(ids)
    return this.marksOf(ids, Object.keys(sheets))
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
    if (!resource) return
    await resource.takeSheet(id, data, picture === undefined ? null : `data:image/png;base64,${picture}`)
    if (resource === this.host.project()) this.host.drawAgain()
  }

  private marksOf(mapIds: readonly string[], sheetIds: readonly string[]): GameMarks {
    const { loader } = this.host
    const project = loader.runProject
    const marked = <T>(ids: readonly string[], now: (id: string) => T | undefined, mark: (value: T) => string) =>
      Object.fromEntries(
        ids.flatMap((id) => {
          const value = now(id)
          return value === undefined ? [] : [[id, mark(value)]]
        }),
      )
    return {
      game: project ? gameMark(project) : 'none',
      maps: marked(mapIds, (id) => loader.mapNow(id), mapMark),
      sheets: marked(sheetIds, (id) => this.sheetNow(id), sheetMark),
    }
  }

  private sheetNow(id: string): SpriteSetData | undefined {
    return this.sheets.get(id)?.() ?? this.host.project()?.spriteSets.get(id)?.data
  }
}
