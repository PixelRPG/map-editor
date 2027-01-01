import GLib from '@girs/glib-2.0'
import { fileProblem, MAX_FILE_BYTES } from '@pixelrpg/engine'

import { EarlierDays } from './earlier-days.ts'
import { fileExists, readBinaryFile, readFileInFolder, writeJsonFile } from './file-io.ts'
import { DRAWN_ON, KeptGames } from './kept-games.ts'
import type { ProjectStore } from './project-store.ts'

/** When somebody began to draw on a picture the last time, by sheet and number. */
type DrawnOn = Record<string, Record<string, number>>

/**
 * Which pictures of a game were ever drawn on. Whoever opens the drawing page learns from this small file alone
 * whether a picture used to be different: to compare the sheets themselves would make the page open slower.
 */
export class DrawnPictures {
  constructor(
    private readonly projectPath: string,
    private readonly kept = new KeptGames(),
  ) {}

  /** When the last time began on which one of these was drawn on, `null` for never. */
  lastOf(spriteSetId: string, spriteIds: readonly number[]): number | null {
    const sheet = this.all()[spriteSetId]
    const times = sheet ? spriteIds.flatMap((id) => sheet[id] ?? []) : []
    return times.length > 0 ? Math.max(...times) : null
  }

  add(spriteSetId: string, spriteIds: readonly number[], at: number): void {
    const file = this.file()
    if (!file || spriteIds.length === 0) return
    const all = this.all()
    writeJsonFile(file, {
      ...all,
      [spriteSetId]: { ...all[spriteSetId], ...Object.fromEntries(spriteIds.map((id) => [id, at])) },
    })
  }

  private all(): DrawnOn {
    const file = this.file()
    const bytes = file && fileExists(file) ? readBinaryFile(file) : null
    try {
      const all = bytes && (JSON.parse(new TextDecoder().decode(bytes)) as unknown)
      return typeof all === 'object' && all !== null ? (all as DrawnOn) : {}
    } catch {
      return {}
    }
  }

  private file(): string | null {
    const dir = this.kept.find(this.projectPath)
    return dir && GLib.build_filenamev([dir, DRAWN_ON])
  }
}

/** Where the files of a sheet are, in the folder of the game; `null` for one that is not in there. */
export function sheetFiles(
  { resource }: Pick<ProjectStore, 'resource'>,
  spriteSetId: string,
): { readonly descriptor: string; readonly image: string } | null {
  const set = resource?.spriteSets.get(spriteSetId)
  const image = set?.data?.image?.path
  if (!resource || !set || !image) return null
  const folder = `${GLib.canonicalize_filename(GLib.path_get_dirname(resource.path), null)}/`
  const descriptor = GLib.canonicalize_filename(set.path, null)
  const picture = GLib.canonicalize_filename(image, GLib.path_get_dirname(descriptor))
  if (!descriptor.startsWith(folder) || !picture.startsWith(folder)) return null
  return { descriptor: descriptor.slice(folder.length), image: picture.slice(folder.length) }
}

/** The file with the picture of a sheet as it is now; `null` for one that is not in the folder of the game. */
export function sheetPicture(store: Pick<ProjectStore, 'resource'>, spriteSetId: string): Uint8Array | null {
  const files = sheetFiles(store, spriteSetId)
  if (!store.resource || !files) return null
  const folder = GLib.path_get_dirname(store.resource.path)
  const bytes = readFileInFolder(folder, files.image, MAX_FILE_BYTES.picture)
  return bytes && !fileProblem(files.image, 'picture', bytes) ? bytes : null
}

/** Keeps each sheet as it was before the first stroke since the game was opened. */
export class PictureKeeper {
  /** By sheet: the pictures that are in what was kept, and those that are written down as drawn on. */
  private readonly sheets = new Map<string, { readonly kept: ReadonlySet<number>; readonly drawn: Set<number> }>()

  constructor(
    private readonly store: Pick<ProjectStore, 'on' | 'resource'>,
    private readonly days: EarlierDays = new EarlierDays(),
    private readonly kept = new KeptGames(),
  ) {
    store.on('project-changed', () => this.sheets.clear())
    store.on('picture-changing', ({ spriteSetId, spriteIds }) => this.keep(spriteSetId, spriteIds))
  }

  private keep(spriteSetId: string, spriteIds: readonly number[]): void {
    const path = this.store.resource?.path
    if (!path) return
    const sheet = this.sheets.get(spriteSetId) ?? { kept: this.keepSheet(path, spriteSetId), drawn: new Set() }
    this.sheets.set(spriteSetId, sheet)
    // One that was added since was never different.
    const fresh = spriteIds.filter((id) => sheet.kept.has(id) && !sheet.drawn.has(id))
    for (const id of fresh) sheet.drawn.add(id)
    new DrawnPictures(path, this.kept).add(spriteSetId, fresh, Date.now())
  }

  /** The pictures that are in it. */
  private keepSheet(projectPath: string, spriteSetId: string): ReadonlySet<number> {
    const files = sheetFiles(this.store, spriteSetId)
    const isKept = files && this.days.keepSheet(projectPath, spriteSetId, [files.descriptor, files.image])
    const sprites = this.store.resource?.spriteSets.get(spriteSetId)?.data?.sprites ?? []
    return new Set(isKept ? sprites.map(({ id }) => id) : [])
  }
}
