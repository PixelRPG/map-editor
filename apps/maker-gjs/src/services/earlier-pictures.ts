import GLib from '@girs/glib-2.0'
import { changeBetween, joinedPicture, type Picture } from '@pixelrpg/drawing'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { EarlierSource, EarlierVersion } from '@pixelrpg/gjs'
import { uiLocale } from '@pixelrpg/gjs/ui-locale'
import { gettext as _ } from 'gettext'

import { dayTitle } from '../widgets/earlier-days-dialog.ts'
import { EarlierDays } from './earlier-days.ts'
import type { KeptFile } from './earlier-days.files.ts'
import { readBinaryFile } from './file-io.ts'
import { isOwnGame } from './own-game-files.ts'
import { type FigurePlace, type PicturePlace, type PiecePlace, tilesOf } from './picture-edits.ts'
import { DrawnPictures, sheetFiles } from './picture-keeper.ts'
import type { ProjectStore } from './project-store.ts'
import { readPictures } from './sheet-file.ts'
import { shippedSheetOf } from './starter-pack-catalog.ts'

/** A picture of the page. */
type Place = PicturePlace | PiecePlace | FigurePlace

/** The one that was left a moment ago. */
const JUST_NOW = 'now'

type EarlierStore = Pick<ProjectStore, 'resource' | 'pictures'>

/** What a spec brings its own of. */
const PARTS = {
  days: () => new EarlierDays() as Pick<EarlierDays, 'list' | 'sheets' | 'read' | 'since'>,
  drawn: (projectPath: string) => new DrawnPictures(projectPath) as Pick<DrawnPictures, 'lastOf'>,
  isOwn: (projectPath: string): boolean => isOwnGame(projectPath),
  shipped: shippedSheetOf,
}

/** A sheet as it was. */
interface SheetThen {
  /** When that was; 0 for the beginning. */
  readonly at: number
  readonly name: string
  readonly data: SpriteSetData
  readonly image: Uint8Array
}

/**
 * How pictures used to be, for the page they are drawn on: one place for each paper, all on one sheet. A figure
 * comes back with its steps, also those on no paper. Nothing is read before somebody asks, and of games that are
 * not in a folder of the app nothing is kept.
 */
export function earlierPictures(
  store: EarlierStore,
  papers: readonly Place[],
  parts: Partial<typeof PARTS> = {},
): EarlierSource | undefined {
  const { days: daysNow, drawn, isOwn, shipped } = { ...PARTS, ...parts }
  const { resource, pictures } = store
  const [{ spriteSetId }] = papers
  if (!resource || !isOwn(resource.path)) return undefined
  const shown = papers.flatMap(tilesOf)
  const along = papers.flatMap((place) => ('along' in place ? place.along.map(({ spriteId }) => spriteId) : []))
  const ids = [...new Set([...shown, ...along])]
  const readNow = (ids: readonly number[]) => pictures.readTiles({ spriteSetId, spriteIds: ids, columns: 1 })

  /** All pictures of each version by their number, as they were read last. */
  const known = new Map<string, ReadonlyMap<number, Picture>>()
  const versionOf = (id: string, name: string, then: ReadonlyMap<number, Picture>): EarlierVersion => {
    known.set(id, then)
    return { id, name, pictures: papers.map((place) => paperThen(place, then)) }
  }
  /** What was there before one was taken: it is nowhere else. */
  let left: EarlierVersion | null = null

  /** Every different file of the sheet. */
  const sheetsThen = (): SheetThen[] => {
    const files = sheetFiles(store, spriteSetId)
    const days = daysNow()
    const seen = new Set<string>()
    const sheetOf = (at: number, name: string, kept: readonly KeptFile[]): SheetThen[] => {
      const [descriptor, image] = [files?.descriptor, files?.image].map((path) => kept.find((one) => one.path === path))
      const mark = `${descriptor?.mark} ${image?.mark}`
      if (!descriptor || !image || seen.has(mark)) return []
      seen.add(mark)
      const [text, bytes] = [descriptor, image].map((file) => days.read(resource.path, file))
      const data = text && dataFrom(text)
      return data && bytes ? [{ at, name, data, image: bytes }] : []
    }
    const first = shipped(spriteSetId)
    const image = first && readBinaryFile(first.imagePath)
    return [
      // Of several that are alike the first one here gives the name: the end of a day says more than a time of it.
      // Translators: how a picture of the game looked before anybody drew on it.
      ...(first && image ? [{ at: 0, name: _('At first'), data: first.data, image }] : []),
      ...days.list(resource.path).flatMap((day) => sheetOf(day.changedAt, dayTitle(day), day.files)),
      ...days
        .sheets(resource.path, spriteSetId)
        .flatMap(({ keptAt, files: kept }) => sheetOf(keptAt, momentName(keptAt), kept)),
    ]
  }

  return {
    isThere() {
      const last = drawn(resource.path).lastOf(spriteSetId, ids)
      return last !== null && (last >= daysNow().since || shipped(spriteSetId) !== null)
    },
    read() {
      const sheet = resource.spriteSets.get(spriteSetId)?.data
      if (!sheet) return []
      const seen = new Set<string>()
      const versions = sheetsThen().flatMap(({ at, name, data, image }) => {
        const isOfSize = data.spriteWidth === sheet.spriteWidth && data.spriteHeight === sheet.spriteHeight
        const there = new Set(data.sprites.map(({ id }) => id))
        if (data.id !== sheet.id || !isOfSize || !shown.every((id) => there.has(id))) return []
        const common = ids.filter((id) => there.has(id))
        const pictures = readPictures(image, data, common)
        if (!pictures) return []
        const version = versionOf(`${at}`, name, new Map(common.map((id, one) => [id, pictures[one]])))
        const key = keyOf(version.pictures)
        if (seen.has(key)) return []
        seen.add(key)
        return [{ at, version }]
      })
      const all = versions.sort((one, other) => other.at - one.at).map(({ version }) => version)
      return left ? [left, ...all] : all
    },
    take(id) {
      const then = known.get(id)
      const changed = then ? [...then.keys()] : []
      const now = then && pictures.readTiles({ spriteSetId, spriteIds: changed, columns: 1 })
      if (!then || !now) return null
      const changes = new Map([...then].map(([one, picture], at) => [one, changeBetween(now[at], picture)] as const))
      if (pictures.changeAll(spriteSetId, changes) === null) return null
      // Translators: how a picture looked until an older one was taken in its place a moment ago.
      left = versionOf(JUST_NOW, _('Just now'), new Map(changed.map((one, at) => [one, now[at]])))
      return left
    },
  }
}

function paperThen(place: Place, then: ReadonlyMap<number, Picture>): Picture {
  const tiles = tilesOf(place).flatMap((id) => then.get(id) ?? [])
  return 'columns' in place ? joinedPicture(tiles, place.columns) : tiles[0]
}

/** The same for pictures that look the same: what is clear has a colour nobody sees. */
function keyOf(pictures: readonly Picture[]): string {
  const sum = GLib.Checksum.new(GLib.ChecksumType.SHA256) as GLib.Checksum
  for (const { data, width, height, stride = width * 4 } of pictures) {
    const seen = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = y * stride + x * 4
        if (data[from + 3] > 0) seen.set(data.subarray(from, from + 4), (y * width + x) * 4)
      }
    }
    sum.update(seen)
  }
  return sum.get_string()
}

/** "Yesterday, 14:05": before somebody began to draw then. */
function momentName(at: number): string {
  const isToday = new Date(at).toDateString() === new Date().toDateString()
  const day = isToday ? _('Today') : dayTitle({ changedAt: at })
  return `${day}, ${new Date(at).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit' })}`
}

function dataFrom(text: Uint8Array): SpriteSetData | null {
  try {
    const data = JSON.parse(new TextDecoder().decode(text)) as SpriteSetData
    return Array.isArray(data.sprites) ? data : null
  } catch {
    return null
  }
}
