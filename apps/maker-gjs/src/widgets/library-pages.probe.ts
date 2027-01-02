/** The widget half of `library-pages.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import {
  BUILT_IN_COMPONENT_SPECS,
  type CharacterDefinition,
  createSpriteSetRemoveOp,
  type EntityDefinition,
} from '@pixelrpg/engine'
import { until } from '@pixelrpg/engine/until'
import { GalleryCard } from '@pixelrpg/gjs'

import type { ProjectStore } from '../services/project-store.ts'
import { isUsed } from '../services/sheet-users.ts'
import { CastDetailPane } from './cast/cast-detail-pane.ts'
import { CastRosterRow } from './cast/roster-row.ts'
import { CastView } from './cast-view.ts'
import { LibraryView } from './library-view.ts'
import { ObjectDetailPane } from './objects/object-detail-pane.ts'
import { ObjectsView } from './objects-view.ts'
import { addSpareFigure, openGame } from './every-page.probe.ts'
import type { LibrarySearch } from './library-search.ts'
import { TilesDetailPane } from './tiles/tiles-detail-pane.ts'
import { TilesView } from './tiles-view.ts'

export { hasDisplay } from './display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 400 && context.iteration(false); i++);
}

/** A gallery with its page beside it, on screen. */
function shown(...halves: Gtk.Widget[]): () => void {
  const box = new Gtk.Box()
  for (const half of halves) box.append(half)
  const window = new Adw.Window({ content: box, defaultWidth: 900, defaultHeight: 600 })
  window.present()
  settle()
  return () => window.destroy()
}

const person = (id: string): EntityDefinition =>
  ({ id, name: id, components: [{ type: 'dialogue', lines: ['Hello'] }], editorData: { template: 'npc' } }) as never
const figure = (id: string) => ({ id, name: id, spriteSetId: '', animations: [] }) as unknown as CharacterDefinition

/** The Things page and the Characters page with the same two people. `library` changes it as a friend does. */
export function openLibrary() {
  Adw.init()
  const pages = {
    things() {
      const view = new ObjectsView()
      const detail = new ObjectDetailPane()
      view.attachDetail(detail)
      const show = (id: string) => view.focusObject(id)
      const set = (ids: string[], byPeer = true, isOther = false) => view.setObjects(ids.map(person), byPeer, isOther)
      return { view, detail, show, set }
    },
    characters() {
      const view = new CastView()
      const detail = new CastDetailPane()
      view.attachDetail(detail)
      const show = (id: string) => view.focusCharacter(id)
      const set = (ids: string[], byPeer = true, isOther = false) =>
        view.setCharacters(ids.map(figure), new Map(), byPeer, isOther)
      return { view, detail, show, set }
    },
  }
  return Object.entries(pages).map(([name, make]) => {
    const { view, detail, show, set } = make()
    return {
      name,
      library: (...ids: string[]) => set(ids),
      /** The list after a delete of one's own. */
      delete: (...left: string[]) => set(left, false),
      /** The list of another project, which comes without an empty one before it. */
      openProject: (...ids: string[]) => set(ids, false, true),
      close: shown(view, detail),
      isEmpty: () => detail._detail_stack.get_visible_child_name() === 'empty',
      open: () => view.activeItemId,
      /** Go to another page of the app. */
      leave: () => view.get_parent()?.set_visible(false),
      /** Open `id` as the app does after it was made; whether its row is chosen, and how far down it is in the list one sees, 0 to 1. */
      show(id: string) {
        show(id)
        settle()
        view.get_parent()?.set_visible(true)
        const row = (view as unknown as { _rows: Map<string, Gtk.Widget> })._rows.get(id)
        const viewport = row?.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport
        for (let i = 0; i < 200 && !viewport.vadjustment?.value; i++) {
          settle()
          GLib.usleep(5000)
        }
        // From the content and how far it is scrolled: where the row is drawn only follows with the next layout.
        const [, at] = row?.compute_bounds(viewport.get_child() as Gtk.Widget) ?? [false, null]
        const down = (at?.get_y() ?? -1) - (viewport.vadjustment?.value ?? 0)
        const isChosen = ((row?.get_state_flags() ?? 0) & Gtk.StateFlags.SELECTED) !== 0
        return { isChosen, place: down / viewport.get_height() }
      },
    }
  })
}

/** The names on the rows and cards below `widget` that are to be seen, from top to bottom. */
function namesBelow(widget: Gtk.Widget): string[] {
  if (!widget.get_mapped()) return []
  if (widget instanceof CastRosterRow) return [widget.characterName]
  if (widget instanceof Adw.ActionRow) return [widget.title]
  if (widget instanceof GalleryCard) return [(widget as unknown as { _item: { title: string } })._item.title]
  const names: string[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) names.push(...namesBelow(child))
  return names
}

/** What every page with a search has: `look` types a word. */
function searchOn(view: ObjectsView | CastView | TilesView) {
  const { entry } = (view as unknown as { _search: LibrarySearch })._search
  return {
    listed: () => namesBelow(view),
    hasSearch: () => entry.get_mapped(),
    saysNothing: () => view._nothing_found.get_mapped(),
    look(word: string) {
      entry.set_text(word)
      entry.emit('search-changed')
      settle()
    },
    enter: () => entry.emit('activate'),
    open: () => view.activeItemId,
  }
}

/** The page of an enemy, and what the page writes. */
export function openEnemy() {
  Adw.init()
  const view = new ObjectsView()
  const detail = new ObjectDetailPane()
  view.attachDetail(detail)
  view.setComponentRegistry(BUILT_IN_COMPONENT_SPECS)
  const components = [{ type: 'movement', tilesPerSec: 2 }, { type: 'hostile' }, { type: 'stats' }]
  view.setObjects([{ id: 'slime', name: 'Slime', components }, person('Pia')])
  const written: EntityDefinition[] = []
  view.connect('object-changed', (_view: ObjectsView, json: string) => void written.push(JSON.parse(json)))
  const { _level_choice: level } = detail
  return {
    close: shown(view, detail),
    show: (id: string) => {
      view.focusObject(id)
      settle()
    },
    level: () => (level.get_visible() ? level.getBehaviour() : null),
    note: () => level.get_description(),
    pick: (value: string) => level.emit('behaviour-changed', value),
    /** A number changed by hand, further down on the page. */
    edit: (type: string, field: Record<string, number>) => {
      const last = written.at(-1) as EntityDefinition
      const next = { ...last, components: last.components.map((c) => (c.type === type ? { ...c, ...field } : c)) }
      detail._editor.emit('entity-changed', JSON.stringify(next))
    },
    written: () => written.at(-1)?.components,
  }
}

/** The Things page with `count` things, some `more` and the person Pia made last; what is listed, and which one is open. */
export function openManyThings(count: number, ...more: string[]) {
  Adw.init()
  const view = new ObjectsView()
  const detail = new ObjectDetailPane()
  view.attachDetail(detail)
  const thing = (id: string) => ({ id, name: id, components: [] })
  const pia = { ...person('Pia'), editorData: { category: 'npc' } }
  const things = [...Array.from({ length: count }, (_none, i) => thing(`Chest ${i + 1}`)), ...more.map(thing), pia]
  view.setObjects(things)
  return {
    close: shown(view, detail),
    ...searchOn(view),
    /** A friend changes something. */
    again: () => view.setObjects([...things], true),
    show: (id: string) => view.focusObject(id),
    /** The project has these items now. */
    items: (...names: string[]) =>
      view.setItems({ items: names.map((label) => ({ value: label, label })), switches: [], freeKey: undefined }),
    /** What the line at the end says about them. */
    itemsLine: () => (view._items_line.get_mapped() ? view._items_words.get_label() : null),
    /** The thing `id` is a door to `maps` now. */
    lead(id: string, ...maps: string[]) {
      view.marksOf = () => new Map([[id, { leadsTo: maps }]])
      view.refreshMarks()
    },
  }
}

/** The Characters page with a hero, `count` people and some `more`. */
export function openManyPeople(count: number, ...more: string[]) {
  Adw.init()
  const view = new CastView()
  view.attachDetail(new CastDetailPane())
  const names = [...Array.from({ length: count }, (_none, i) => `Guard ${i + 1}`), ...more]
  const hero = { ...figure('Hero'), kind: 'hero' as const, isPlayer: true }
  view.setCharacters([hero, ...names.map((id) => ({ ...figure(id), kind: 'npc' as const }))], new Map())
  return {
    close: shown(view),
    ...searchOn(view),
    hasFilter: () => view._role_filter.get_mapped(),
    pick(role: 'all' | 'heroes' | 'npcs') {
      view._role_filter.set_active_name(role)
      settle()
    },
    show(id: string) {
      view.focusCharacter(id)
      settle()
    },
    /** The least width the page takes, and the height of a row. */
    size: () => {
      const row = (view as unknown as { _rows: Map<string, Gtk.Widget> })._rows.get('Hero')
      return { width: view.measure(Gtk.Orientation.HORIZONTAL, -1)[0], row: row?.get_height() ?? 0 }
    },
  }
}

/** The Graphics page with figures of these names, and no tileset. */
export function openManyPictures(...names: string[]) {
  Adw.init()
  const view = new TilesView()
  view.attachDetail(new TilesDetailPane())
  view.setAppearances(
    names.map((name) => ({ id: name, name })),
    new Map(),
  )
  return { close: shown(view), ...searchOn(view), show: (id: string) => view.focusAppearance(id) }
}

/** The marks of a friend on a list that changed while nobody saw it: before it is shown, and after. */
export function marksOnHiddenList(): number[] {
  Adw.init()
  const view = new ObjectsView()
  view.attachDetail(new ObjectDetailPane())
  const marks = () => {
    const rows = (view as unknown as { _peerDots: Map<string, { _dots: unknown[] }> })._peerDots
    return rows.get('miller')?._dots.length ?? 0
  }
  view.setPeerMarkers(new Map([['miller', [{ peerId: 'mia', name: 'Mia', color: '#ff0000', isAI: false }]]]))
  view.setObjects(['fairy', 'miller'].map(person), true)
  const hidden = marks()
  const close = shown(view)
  const seen = [hidden, marks()]
  close()
  return seen
}

/** The page of a person called Pia, and what it stores. */
export function openPerson() {
  Adw.init()
  const view = new ObjectsView()
  const detail = new ObjectDetailPane()
  view.attachDetail(detail)
  view.setComponentRegistry(BUILT_IN_COMPONENT_SPECS)
  const pia = person('pia')
  view.setObjects([pia])
  const stored: EntityDefinition[] = []
  view.connect('object-changed', (_view: ObjectsView, json: string) => void stored.push(JSON.parse(json)))
  const close = shown(view, detail)
  return {
    stored,
    close,
    does: () => detail._behaviour_choice.getBehaviour(),
    /** As "Add an ability" does. */
    makeEnemy() {
      const components = [...pia.components, { type: 'hostile', behaviour: 'chase' }]
      detail._editor.emit('entity-changed', JSON.stringify({ ...pia, components }))
      settle()
    },
    pick: (behaviour: string) => detail._behaviour_choice.emit('behaviour-changed', behaviour),
  }
}

/** The page of the first person in the whole Library, on a phone or beside the list; what is on screen when they are deleted. */
export function deleteTheOpenOne(isPhone: boolean) {
  Adw.init()
  const library = new LibraryView()
  library.chip = 'things'
  const view = library.objectsView
  view.setObjects(['fairy', 'miller'].map(person))
  const window = new Adw.Window({ content: library, defaultWidth: isPhone ? 360 : 1000, defaultHeight: 600 })
  window.present()
  settle()
  library.navigation.set_collapsed(isPhone)
  view.focusObject('fairy')
  settle()
  const before = library.navigation.get_show_content()
  view.setObjects([person('miller')])
  const after = { isPage: library.navigation.get_show_content(), open: view.activeItemId }
  window.destroy()
  return { before, ...after }
}

/** The second lines of two people of one name, before and after one of them is put on a map. */
export function linesOfTwoMums(): string[][] {
  Adw.init()
  const view = new ObjectsView()
  const close = shown(view)
  let standsOn: string[] = []
  view.marksOf = () => new Map([['b', { leadsTo: ['Cave'], standsOn }]])
  view.setObjects(['a', 'b'].map(person))
  settle()
  const lines = () =>
    [...(view as unknown as { _rows: Map<string, Adw.ActionRow> })._rows.values()].map((r) => r.subtitle)
  const before = lines()
  standsOn = ['Village', 'Forest', 'Lake']
  view.refreshMarks()
  const answer = [before, lines()]
  close()
  return answer
}

/** How many labels on screen say `words`. */
function countSeen(root: Gtk.Widget, words: string): number {
  if (!root.get_mapped()) return 0
  let count = root instanceof Gtk.Label && root.get_label() === words ? 1 : 0
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) count += countSeen(child, words)
  return count
}

/** The whole Library without anything in it: what is on screen on each of its pages, and what a tap there makes. */
export function openEmptyLibrary(isPhone: boolean) {
  Adw.init()
  const library = new LibraryView()
  const window = new Adw.Window({ content: library, defaultWidth: isPhone ? 360 : 1000, defaultHeight: 600 })
  const { castView: people, objectsView: things, tilesView: pictures } = library
  people.setCharacters([], new Map())
  things.setObjects([])
  window.present()
  library.fullView = true
  library.inspectorCollapsed = isPhone
  settle()
  const made: string[] = []
  things.connect('object-create-requested', (_view: ObjectsView, id: string) => void made.push(id))
  const pages = {
    characters: library._cast_detail._none_page,
    things: library._object_detail._none_page,
    graphics: library._tiles_detail._none_page,
  }
  const lists = { characters: people, things, graphics: pictures }
  const choices = library._object_detail._none_templates
  return {
    look: (chip: keyof typeof pages) => {
      library.chip = chip
      settle()
      return { isSeen: pages[chip].get_mapped(), isInList: pages[chip].is_ancestor(lists[chip]) }
    },
    /** How often one can press “New character” on the page of the people. */
    newButtons() {
      library.chip = 'characters'
      settle()
      return countSeen(library, 'New character')
    },
    width: () => library.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    offered: () => namesBelow(choices),
    tap(at: number) {
      choices.get_row_at_index(at)?.activate()
      return made
    },
    fill() {
      people.setCharacters([figure('fairy')], new Map())
      things.setObjects([person('fairy')])
      pictures.setAppearances([{ id: 'fairy', name: 'Fairy' }], new Map())
      settle()
    },
    close: () => window.destroy(),
  }
}

/** How the three pages of the Library lie in a window of this width. */
export async function layOutPages(width: number) {
  Adw.init()
  const inPage = async <T>(pane: TilesDetailPane | ObjectDetailPane | CastDetailPane, page: string, look: () => T) => {
    pane._detail_stack.set_visible_child_name(page)
    // The clamp gives the width; a window may be larger than it is asked to be.
    const child = new Adw.Clamp({ child: pane, maximumSize: width, tighteningThreshold: width })
    const window = new Gtk.Window({ child, defaultWidth: 1000, defaultHeight: 600 })
    window.present()
    await until(() => pane.get_width() === width)
    settle()
    const seen = look()
    window.destroy()
    return seen
  }
  const [graphics, things, people] = [new TilesDetailPane(), new ObjectDetailPane(), new CastDetailPane()]
  graphics.inspectorCollapsed = width < 600
  const topOf = (part: Gtk.Widget) => part.compute_bounds(graphics)[1].get_y()
  const tools = { walls: graphics._walls_toggle, brushes: graphics._brush_group }
  return {
    isOneRow: await inPage(graphics, 'tileset', () => Math.abs(topOf(tools.walls) - topOf(tools.brushes)) < 8),
    isPlaceWide: await inPage(things, 'info', () => things._place_button.get_width() > width / 2),
    isNameAgain: await inPage(people, 'info', () => people._detail_name.get_mapped()),
  }
}

/** Beside the list on a tablet, and where there is room: how narrow the page of a sheet can get, and where a tile says what it is. */
export async function sheetPageAt(width: number): Promise<{ least: number; isBelow: boolean; isBeside: boolean }> {
  Adw.init()
  const pane = new TilesDetailPane()
  pane._detail_stack.set_visible_child_name('tileset')
  const child = new Adw.Clamp({ child: pane, maximumSize: width, tighteningThreshold: width })
  const window = new Gtk.Window({ child, defaultWidth: 1100, defaultHeight: 600 })
  window.present()
  await until(() => pane.get_width() === width)
  settle()
  pane.revealTileSheet(true)
  const isIn = (slot: Gtk.Widget) => pane._inspector_box.get_parent() === slot
  const seen = {
    least: pane.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
    isBelow: isIn(pane._sheet_slot) && pane._tile_sheet.get_reveal_child(),
    isBeside: isIn(pane._side_slot) && pane._tile_split.get_show_sidebar(),
  }
  window.destroy()
  return seen
}

/** What a page of Graphics shows: the open sheet, the page of the detail, and whether that covers the list. */
interface OpenSheet {
  readonly open: string
  readonly page: string | null
  readonly isPage: boolean
}

/** In a whole game: a sheet nobody draws with is open and deleted, by us or by a friend; then it comes back. */
export async function deleteOpenSheet(kind: 'tileset' | 'character', by: 'us' | 'friend') {
  const { parts, act, close } = await openGame(undefined, addSpareFigure)
  const { _library_view: library, _projectStore: store } = parts as unknown as {
    _library_view: LibraryView
    _projectStore: ProjectStore
  }
  const view: TilesView = library.tilesView
  const look = (): OpenSheet => ({
    open: view.activeItemId,
    page: library._tiles_detail._detail_stack.get_visible_child_name(),
    isPage: library.navigation.get_show_content(),
  })
  try {
    library.fullView = true
    act('library-chip', 'graphics')
    // Its houses go, and nobody draws with their sheets any more.
    for (const { id } of store.mapDatas()) if (id !== store.data?.startup?.initialMapId) store.maps.removeMap(id)
    const id = store.data?.spriteSets?.find(
      (ref) => (ref.category === 'characters') === (kind === 'character') && !isUsed(store.sheetUsers(ref.id)),
    )?.id
    if (!id) throw new Error(`no ${kind} without a use in the game`)
    library.navigation.set_collapsed(true)
    // Waits for the lists, which come after the pictures.
    view.showReturned(id)
    await until(() => view.activeItemId === id)
    const before = look()
    if (by === 'us' && kind === 'tileset') view.emit('spriteset-delete-requested', [id])
    else if (by === 'us')
      (view as unknown as { _onDeleteAppearanceRequested(id: string): void })._onDeleteAppearanceRequested(id)
    else store.applyRemoteProjectOp(createSpriteSetRemoveOp({ peerId: 'mia', seq: 1, spriteSetId: id }))
    await until(() => !store.data?.spriteSets?.some((ref) => ref.id === id))
    // The page lets go once the sheets are loaded again, however long that takes.
    await until(() => view.activeItemId !== id)
    // Nothing else opens after it: both lists come in that same moment, so a few turns are enough.
    for (let i = 0; i < 20; i++) {
      settle()
      await Promise.resolve()
      GLib.usleep(5000)
    }
    const after = look()
    // Only who deleted it has it in the list to bring back.
    if (by === 'friend') return { id, before, after, back: '' }
    await store.comingSheets.bringBack(id)
    await until(() => view.activeItemId === id)
    return { id, before, after, back: look().open }
  } finally {
    close()
  }
}
