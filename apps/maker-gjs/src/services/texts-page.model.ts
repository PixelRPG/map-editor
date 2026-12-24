import {
  type EntityDefinition,
  type GameProjectData,
  isTextMissing,
  type ItemDefinition,
  listedLocales,
  type LocalizedText,
  localesOfText,
  type MapData,
  ownText,
  type RoutineDefinition,
  sameJsonValue,
  type TaskData,
  type TextLanguages,
  textLanguages,
  type TextPlace,
  textPlaces,
  withTextAt,
} from '@pixelrpg/engine'
import { textWritten } from '@pixelrpg/gjs/text-language'

import type { PlacementChange } from './own-map-edit.ts'
import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

/** The slice of the `ProjectStore` the page reads and writes texts through. */
export interface TextsStore {
  readonly data: GameProjectData | null
  mapDatas(): readonly MapData[]
  findEntity(id: string): EntityDefinition | null
  upsertEntity(entity: EntityDefinition, source: 'game'): void
  items(): readonly ItemDefinition[]
  upsertItem(item: ItemDefinition): unknown
  routines(): readonly RoutineDefinition[]
  upsertRoutine(routine: RoutineDefinition): unknown
  tasks(): readonly TaskData[]
  upsertTask(task: TaskData): unknown
  changePlacement(mapId: string, placementId: string, change: PlacementChange): boolean
}

export type TextsFilter = 'missing' | 'all'

/** One text as the page shows it. It keeps its place on the page until the list is made anew. */
export interface TextRow {
  /** What it says in the language the author wrote it in; `''` when it has words in this language only. */
  readonly original: string
  /** Its words in the language of the page; `''` while there are none. */
  readonly words: string
  readonly owner: UsageOwnerRow
  /** The text, or what holds it, was deleted since the list was made. */
  readonly isGone: boolean
  /** The words written here last can still be taken back. */
  readonly canUndo: boolean
}

/** A write from the page, for its Undo. */
interface Written {
  readonly before: LocalizedText
  readonly after: LocalizedText
}

interface Row extends TextRow {
  place: TextPlace
  original: string
  words: string
  owner: UsageOwnerRow
  isGone: boolean
  canUndo: boolean
  written: Written | null
}

/** Whose object holds the text: texts of one holder are told apart by their path. */
const holderOf = ({ owner, placement }: TextPlace): string =>
  JSON.stringify(placement ? [placement.mapId, placement.placementId] : [owner.kind, owner.id])

/** The words to translate from: the first language's, else any other's; `''` when only `locale` has some. */
export function originalWords(text: LocalizedText, locale: string, languages: TextLanguages): string {
  for (const code of [...listedLocales(languages), languages.plain, ...localesOfText(text, languages)]) {
    const words = code === locale ? '' : ownText(text, code, languages)
    if (words) return words
  }
  return ''
}

/**
 * The page of one language: what is missing in it, or every text. A row stays
 * where it is while the page is open, whatever is written here or by a friend,
 * and follows its text when the lines around it change; a new text comes at the end.
 */
export class TextsPageModel {
  private _rows: Row[] = []
  private _missing = 0
  /** What the game said when the rows were last brought up to it. */
  private _known: ReadonlySet<string> = new Set()
  private _filter: TextsFilter = 'missing'

  constructor(
    private readonly store: TextsStore,
    readonly locale: string,
    private readonly characterIds: () => readonly string[] = () => [],
  ) {
    this.show('missing')
  }

  get rows(): readonly TextRow[] {
    return this._rows
  }

  /** How many texts of the game have no words in this language, whatever the page lists. */
  get missing(): number {
    return this._missing
  }

  get filter(): TextsFilter {
    return this._filter
  }

  /** Whether the game still has this language. */
  get isListed(): boolean {
    return !!this.store.data && listedLocales(textLanguages(this.store.data)).includes(this.locale)
  }

  /** Make the list anew. */
  show(filter: TextsFilter): void {
    this._filter = filter
    this._rows = []
    this.refresh()
  }

  /** The project changed, here or at a friend's: bring the rows up to it. */
  refresh(): void {
    const { data } = this.store
    if (!data) return
    const languages = textLanguages(data)
    const maps = this.store.mapDatas()
    const ownerOf = usageOwnerLookup({ project: data, maps, characterIds: this.characterIds() })
    const places = textPlaces(data, maps)
    const isMissing = (place: TextPlace) => isTextMissing(place.text, this.locale, languages)
    this._missing = places.filter(isMissing).length

    const mark: Mark = (text) => originalWords(text, this.locale, languages) || JSON.stringify(text)
    const found = followed(this._rows, places, mark, this._known)
    this._known = marksIn(places, mark)
    const taken = new Set(found.values())
    const show = (place: TextPlace) => ({
      place,
      original: originalWords(place.text, this.locale, languages),
      words: ownText(place.text, this.locale, languages) ?? '',
      owner: ownerOf({
        mapId: place.placement?.mapId ?? null,
        placementId: place.placement?.placementId ?? null,
        owner: place.owner,
      }),
      isGone: false,
    })
    for (const row of this._rows) {
      const place = found.get(row)
      if (place) Object.assign(row, show(place))
      else row.isGone = true
      row.canUndo = !row.isGone && !!row.written && row.words === (this._own(row.written.after) ?? '')
    }
    for (const place of places) {
      if (taken.has(place) || !(this._filter === 'all' ? hasWords(place.text, languages) : isMissing(place))) continue
      this._rows.push({ ...show(place), canUndo: false, written: null })
    }
  }

  /**
   * Write `words` into the text of `row`. `false` when they could not be
   * stored: the text is gone, or it is the name of something that needs one.
   */
  write(row: TextRow, words: string): boolean {
    this.refresh()
    const mine = this._rows.find((one) => one === row)
    const { data } = this.store
    if (!mine || mine.isGone || !data) return false
    // Blanks are no words: the text would count as written and show nothing.
    const value = words.trim() === '' ? '' : words
    if (value === mine.words) return true
    const before = mine.place.text
    const after = textWritten(before, this.locale, textLanguages(data), value)
    if (isNameLeftEmpty(mine.place, after, textLanguages(data))) return false
    return this._put(mine, after, { before: mine.written && mine.canUndo ? mine.written.before : before, after })
  }

  /** Take back what was written into `row` here, and nothing a friend wrote in another language meanwhile. */
  undo(row: TextRow): boolean {
    this.refresh()
    const mine = this._rows.find((one) => one === row)
    const { data } = this.store
    if (!mine?.canUndo || !mine.written || !data) return false
    const { before, after } = mine.written
    const now = mine.place.text
    const languages = textLanguages(data)
    const old = sameJsonValue(now, after) ? before : textWritten(now, this.locale, languages, this._own(before) ?? '')
    return this._put(mine, old, null)
  }

  /** The row first: the store tells everybody at once, this page too, and has to find the row up to date. */
  private _put(row: Row, text: LocalizedText, written: Written | null): boolean {
    const before = { place: row.place, written: row.written }
    Object.assign(row, { place: { ...row.place, text }, written })
    const isStored = this._store(row.place, text)
    if (!isStored) Object.assign(row, before)
    this.refresh()
    return isStored
  }

  private _own(text: LocalizedText): string | undefined {
    return this.store.data ? ownText(text, this.locale, textLanguages(this.store.data)) : undefined
  }

  private _store({ owner, placement, path }: TextPlace, text: LocalizedText): boolean {
    const { store } = this
    if (placement) {
      return store.changePlacement(placement.mapId, placement.placementId, (now) => withTextAt(now, path, text))
    }
    const put = <T extends object>(holder: T | null | undefined, upsert: (next: T) => unknown): boolean => {
      const next = holder ? withTextAt(holder, path, text) : null
      return next !== null && upsert(next) !== null
    }
    const byId = <T extends { id: string }>(list: readonly T[]) => list.find(({ id }) => id === owner.id)
    switch (owner.kind) {
      case 'thing':
        return put(store.findEntity(owner.id), (entity) => store.upsertEntity(entity, 'game'))
      case 'item':
        return put(byId(store.items()), (item) => store.upsertItem(item))
      case 'routine':
        return put(byId(store.routines()), (routine) => store.upsertRoutine(routine))
      case 'task':
        return put(byId(store.tasks()), (task) => store.upsertTask(task))
      default:
        return false
    }
  }
}

function hasWords(text: LocalizedText, languages: TextLanguages): boolean {
  return localesOfText(text, languages).some((code) => !!ownText(text, code, languages))
}

/** An item and a task are called by their name: in the first language it must not be empty. */
function isNameLeftEmpty({ owner, path }: TextPlace, text: LocalizedText, languages: TextLanguages): boolean {
  const isName = path.length === 1 && ((owner.kind === 'item' && path[0] === 'name') || path[0] === 'title')
  return isName && ownText(text, languages.default, languages) === ''
}

/** What a text is recognised by: the words it is translated from, else all it says. */
type Mark = (text: LocalizedText) => string

const pathOf = (place: TextPlace): string => `${holderOf(place)} ${JSON.stringify(place.path)}`

/** Everything a list of places says, to tell a changed text from one that was there before. */
function marksIn(places: readonly TextPlace[], mark: Mark): Set<string> {
  return new Set(places.map((place) => `${holderOf(place)} ${mark(place.text)}`))
}

/**
 * Where the text of each row is now. The same words at the same path are the
 * same text; else the same words elsewhere in the same thing, since a line may
 * have been put in before it; else the path, when its words were changed there.
 * Words `known` before at that path are another line that moved up: the
 * text of the row is gone then.
 */
function followed(
  rows: readonly Row[],
  places: readonly TextPlace[],
  mark: Mark,
  known: ReadonlySet<string>,
): Map<Row, TextPlace> {
  const byPath = new Map(places.map((place) => [pathOf(place), place]))
  const byMark = new Map<string, TextPlace[]>()
  const markOf = (place: TextPlace) => `${holderOf(place)} ${mark(place.text)}`
  for (const place of places) byMark.set(markOf(place), [...(byMark.get(markOf(place)) ?? []), place])

  const found = new Map<Row, TextPlace>()
  const taken = new Set<TextPlace>()
  const settle = (find: (row: Row) => TextPlace | undefined) => {
    for (const row of rows) {
      const place = found.has(row) ? undefined : find(row)
      if (!place || taken.has(place)) continue
      found.set(row, place)
      taken.add(place)
    }
  }
  const atPath = (row: Row, fits: (place: TextPlace) => boolean) => {
    const place = byPath.get(pathOf(row.place))
    return place && fits(place) ? place : undefined
  }
  settle((row) => atPath(row, (place) => markOf(place) === markOf(row.place)))
  settle((row) => byMark.get(markOf(row.place))?.find((place) => !taken.has(place)))
  settle((row) => atPath(row, (place) => !known.has(markOf(place))))
  return found
}
