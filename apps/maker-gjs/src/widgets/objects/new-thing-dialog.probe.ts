/**
 * The widget half of `new-thing-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'
import { BUILT_IN_GAME_SYSTEMS, type EntityTemplate } from '@pixelrpg/engine'
import { until, watched } from '@pixelrpg/engine/until'
import { noteInput, type SpriteSetImportResult } from '@pixelrpg/gjs'
import { turn } from '@pixelrpg/gjs/live-count'

import { ENTITY_TEMPLATES, offeredTemplates } from '../../services/entity-templates.ts'
import { BehaviourChoiceGroup } from './behaviour-choice.ts'
import { FigureChoiceGroup } from './figure-choice.ts'
import { type NewThingAnswers, type NewThingOptions, presentNewThingDialog } from './new-thing-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

function find<T extends Gtk.Widget>(root: Gtk.Widget, is: (widget: Gtk.Widget) => widget is T): T | null {
  if (is(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, is)
    if (found) return found
  }
  return null
}

/** What Enter does on a card: its button is the one stop of the keyboard in the cell. */
function pressCard(cell: Gtk.FlowBoxChild | null | undefined): void {
  const card = cell?.get_child()
  if (card instanceof Gtk.Button) card.emit('clicked')
}

/** Open the row `title` of `page`: the rows of its list. */
function listOf(page: Gtk.Widget, title: string): Adw.ActionRow[] {
  const isRow = (w: Gtk.Widget): w is Adw.ActionRow => w instanceof Adw.ActionRow
  find(page, (w): w is Adw.ActionRow => isRow(w) && w.title === title)?.activate()
  const list = (page.get_root() as Adw.Window).get_visible_dialog()
  const rows: Adw.ActionRow[] = []
  const walk = (widget: Gtk.Widget) => {
    if (isRow(widget)) rows.push(widget)
    else for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  if (list) walk(list)
  return rows
}

/** Press Enter on the first card, as the grid reports it; answer the title of the page that is then open. */
export function enterOnFirstCard(): string | null {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  presentNewThingDialog(window, { templates: ENTITY_TEMPLATES, existingNames: [], items: [] }, () => {})
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  const title = pages?.get_visible_page()?.get_title() ?? null
  window.destroy()
  return title
}

/** What the gate page offers in a project with a ticket and Tom's key. */
export function gateOffers(): string[] {
  let offered: string[] = []
  gateKey(undefined, (page) => {
    offered = listOf(page, 'What opens it?').map((row) => row.title)
  })
  return offered
}

/** Pick `title` on the gate page and create it: what opens the gate. */
export function gateOpenedBy(title: string) {
  let made: NewThingAnswers = {}
  gateKey(
    undefined,
    (page) => {
      listOf(page, 'What opens it?')
        .find((row) => row.title === title)
        ?.activate()
    },
    (answers) => (made = answers),
  )
  const { itemId, switchFlag } = made
  return switchFlag === undefined ? { itemId } : { switchFlag }
}

/** Create a gate without touching anything, in a project that has Tom's key: the key it is opened by. */
export function gateKey(
  freeKey?: string,
  look: (page: Gtk.Widget) => void = () => {},
  onMade: (answers: NewThingAnswers) => void = () => {},
): string | undefined {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  let key: string | undefined
  const templates = ENTITY_TEMPLATES.filter(({ id }) => id === 'lock')
  const items = [
    { value: 'ticket', label: 'Ticket' },
    { value: 'toms', label: "Tom's key" },
  ]
  const switches = [{ thingId: 'lever', name: 'Lever', flag: 'lever-is-on' }]
  presentNewThingDialog(window, { templates, existingNames: [], freeKey, items, switches }, (_id, answers) => {
    key = answers.itemId
    onMade(answers)
  })
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  const page = pages?.get_visible_page()
  if (page) look(page)
  const create = page && find(page, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')
  create?.emit('clicked')
  window.destroy()
  return key
}

/** Make an item called `name` in a game that has a net and knows a picture for "Fish": which picture and item come out. */
export function newItemCalled(name: string) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  let answers: NewThingAnswers | null = null
  const [only] = ENTITY_TEMPLATES.filter(({ id }) => id === 'item')
  const options: NewThingOptions = {
    templates: [only],
    existingNames: [],
    items: [{ value: 'net', label: 'Net', picture: { spriteSetId: 'town', spriteId: 4 } }],
    pictures: {},
    pictureForName: (typed) => (typed === 'Item' ? null : { spriteSetId: 'town', spriteId: 7 }),
  }
  presentNewThingDialog(window, options, (_id, given) => (answers = given), only)
  const entry = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  if (name) entry?.set_text(name)
  find(window, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')?.emit('clicked')
  window.destroy()
  const { picture } = (answers ?? {}) as NewThingAnswers
  return picture ? `${picture.spriteSetId} ${picture.ids}` : null
}

/** What "Which item is it?" says while each of `names` is typed for a new item, in a game that has a net. */
export function itemRowSays(names: readonly string[]) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  const [only] = ENTITY_TEMPLATES.filter(({ id }) => id === 'item')
  const options: NewThingOptions = { templates: [only], existingNames: [], items: [{ value: 'net', label: 'Net' }] }
  presentNewThingDialog(window, options, () => {}, only)
  const entry = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  const row = find(window, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.title === 'Which item is it?')
  const said = names.map((name) => {
    entry?.set_text(name)
    return row?.subtitle
  })
  window.destroy()
  return said
}

/** The rows that show for a new weapon in a game with an axe, or without one, and what Create hands over. */
export function newWeapon(name?: string) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  let answers: NewThingAnswers | null = null
  const only = BUILT_IN_GAME_SYSTEMS['combat-action'].templates?.find(({ id }) => id === 'weapon') as EntityTemplate
  const options: NewThingOptions = {
    templates: [only],
    existingNames: [],
    items: [{ value: 'net', label: 'Net' }, ...(name ? [{ value: 'axe', label: name, isWeapon: true }] : [])],
    pictures: {},
    pictureToCome: () => Gdk.Paintable.new_empty(16, 16),
  }
  presentNewThingDialog(window, options, (_id, given) => (answers = given), only)
  const entry = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  if (name) entry?.set_text(name)
  const rows: string[] = []
  const walk = (widget: Gtk.Widget) => {
    if (widget instanceof Adw.PreferencesRow && widget.get_visible()) rows.push(widget.get_title())
    else for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(window)
  const row = find(window, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.get_title() === 'Picture')
  const note = row?.get_subtitle()
  find(window, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')?.emit('clicked')
  window.destroy()
  const { name: called, strength, itemId } = (answers ?? {}) as NewThingAnswers
  return { rows, note, given: { name: called, strength, itemId } }
}

/** The pictures offered at once for a new item called `name`, by their words, and the one Create hands over after a click on the last. */
export async function fewPictures(name: string): Promise<{ words: string[]; picked: string | null }> {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  let answers: NewThingAnswers | null = null
  const [only] = ENTITY_TEMPLATES.filter(({ id }) => id === 'item')
  const sprites = [['fish'], ['coin'], ['wall'], ['fish']].map((tags, i) => ({ id: i + 1, col: i, row: 0, tags }))
  const sheet = { data: { id: 'town', columns: 4, sprites }, getSprite: () => null }
  const options: NewThingOptions = {
    templates: [only],
    existingNames: [],
    items: [{ value: 'net', label: 'Net' }],
    pictures: { spriteSets: [{ value: 'town', label: 'A set' }], pictureSheet: async () => sheet as never },
    pictureForName: () => null,
  }
  presentNewThingDialog(window, options, (_id, given) => (answers = given), only)
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
  find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)?.set_text(name)
  const cards: Gtk.Button[] = []
  const walk = (widget: Gtk.Widget) => {
    if (!widget.get_visible()) return
    if (widget instanceof Gtk.FlowBoxChild && widget.get_child() instanceof Gtk.Button)
      cards.push(widget.get_child() as Gtk.Button)
    else for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) walk(child)
  }
  walk(window)
  const words = cards.slice(0, 2).map((card) => card.get_tooltip_text() ?? '')
  cards[1]?.emit('clicked')
  find(window, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')?.emit('clicked')
  window.destroy()
  const { picture } = (answers ?? {}) as NewThingAnswers
  return { words, picked: picture ? `${picture.spriteSetId} ${picture.ids}` : null }
}

/** What the row of the picture says while `names` are typed one after the other in the same game, after a press with a `finger` or a mouse. */
export function pictureNotes(names: readonly string[], finger: boolean): string[] {
  noteInput(finger)
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  const [item] = ENTITY_TEMPLATES.filter(({ id }) => id === 'item')
  const only = { ...item, picture: { spriteSetId: 'town', spriteId: 0 } }
  const options: NewThingOptions = {
    templates: [only],
    existingNames: [],
    items: [{ value: 'net', label: 'Net' }],
    pictures: { spriteSets: [{ value: 'town', label: 'A set' }] },
    pictureForName: (typed) => (typed === 'Fish' ? { spriteSetId: 'town', spriteId: 7 } : null),
  }
  presentNewThingDialog(window, options, () => {}, only)
  const entry = find(window, (w): w is Adw.EntryRow => w instanceof Adw.EntryRow)
  const row = find(window, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.get_title() === 'Picture')
  const notes = [entry?.get_text() ?? '', ...names].map((name) => {
    entry?.set_text(name)
    return row?.get_subtitle() ?? ''
  })
  window.destroy()
  return notes
}

/** Open the card for a person, click the look `id` and Create: who was asked for looks, what was offered, what came out. */
export function newPersonWithFigure(id: string) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const asked: string[] = []
  const figuresOf = (templateId: string) => {
    asked.push(templateId)
    return ['people-merchant', 'people-granny', 'people-child'].map((figure) => ({
      id: figure,
      label: figure,
      picture: Gdk.Paintable.new_empty(16, 16),
    }))
  }
  let created: { template: string; behaviour?: string; figure?: string } | null = null
  const options = { templates: ENTITY_TEMPLATES.slice(0, 1), existingNames: [], items: [], figuresOf }
  presentNewThingDialog(window, options, (template, { behaviour, figure }) => {
    created = { template, behaviour, figure }
  })
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  const page = pages?.get_visible_page()
  const group = page && find(page, (widget) => widget instanceof FigureChoiceGroup)
  const suggested = group?.getFigure()
  const offered: string[] = []
  const buttonOf = (label: string) => {
    if (!group) return null
    return find(group, (widget): widget is Gtk.ToggleButton => {
      return (
        widget instanceof Gtk.ToggleButton &&
        !!find(widget, (w): w is Gtk.Label => w instanceof Gtk.Label && w.label === label)
      )
    })
  }
  for (const figure of ['people-merchant', 'people-granny', 'people-child']) if (buttonOf(figure)) offered.push(figure)
  buttonOf(id)?.set_active(true)
  // By its text: the name row has a button of its own that looks the same.
  const create = page && find(page, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')
  create?.emit('clicked')
  window.destroy()
  return { asked, offered, suggested, created }
}

/** How many of `count` figures one sees at first with the first or `suggested` one picked, and after "More figures…"; and who has the keys then. */
export function figuresAtOnce(count: number, suggested = 0) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const names = Array.from({ length: count }, (_, i) => `figure ${i + 1}`)
  const cards = names.map((id) => ({ id, label: id, picture: Gdk.Paintable.new_empty(16, 16) }))
  const group = new FigureChoiceGroup({}, cards)
  window.set_content(group)
  window.present()
  group.suggest(names[suggested])
  const seen = () =>
    names.filter((name) => {
      const label = find(group, (w): w is Gtk.Label => w instanceof Gtk.Label && w.label === name)
      return label?.get_mapped()
    }).length
  const more = find(group, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'More figures…')
  const first = seen()
  const isOffered = more?.get_visible() ?? false
  if (isOffered) more?.emit('clicked')
  const focus = window.get_focus()
  const focused = focus && find(focus, (w): w is Gtk.Label => w instanceof Gtk.Label)?.label
  const answer = { first, isOffered, after: seen(), focused: focused ?? null, picked: group.getFigure() }
  window.destroy()
  return answer
}

/** What the page of a new `templateId` shows as its look, before anything is picked, and what comes out as its figure. */
export function lookOfNew(templateId: string) {
  const window = new Adw.Window({ content: new Gtk.Box() })
  window.present()
  let figure: string | undefined | null = null
  const [only] = offeredTemplates().filter(({ id }) => id === templateId)
  const pictureToCome = () => Gdk.Paintable.new_empty(16, 16)
  presentNewThingDialog(
    window,
    { templates: [], existingNames: [], items: [], pictureToCome },
    (_id, given) => {
      figure = given.figure
    },
    only,
  )
  const group = find(window, (widget) => widget instanceof FigureChoiceGroup) as FigureChoiceGroup | null
  const picked = group?.getFigure()
  const create = find(window, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')
  create?.emit('clicked')
  window.destroy()
  return { picked, figure }
}

/** Bring a picture of one's own for a new `templateId`, then Create; `null` where nobody is asked for one. */
export function newThingWithOwnPicture(templateId: string, figures: readonly string[], back = false) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const picture = { data: { id: 'dragon' }, sourcePath: '/nowhere.png' } as SpriteSetImportResult
  let answers: NewThingAnswers | null = null
  const options: NewThingOptions = {
    templates: offeredTemplates().filter(({ id }) => id === templateId),
    existingNames: [],

    items: [],
    figuresOf: () => figures.map((id) => ({ id, label: id, picture: Gdk.Paintable.new_empty(16, 16) })),
    askOwnPicture: (_parent, onChosen) => onChosen(picture),
  }
  presentNewThingDialog(window, options, (_template, given) => {
    answers = given
  })
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  // A chest asks what is inside before its name.
  if (pages) pressIn(pages.get_visible_page(), 'Decide later')
  const page = pages?.get_visible_page()
  const press = (label: string) => {
    const button = page && find(page, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === label)
    button?.emit('clicked')
    return button !== null && button !== undefined
  }
  const isAsked = press('Picture from a file…')
  if (back) (page && find(page, (w) => w instanceof Gtk.ToggleButton))?.set_active(true)
  press('Create')
  window.destroy()
  const { figure, ownLook } = (answers ?? {}) as NewThingAnswers
  return { isAsked, figure, isOwn: ownLook?.sheet === picture }
}

/** Open the card for a thing to pick up and choose `item`, with or without a name typed before; what comes out. */
export function newItemThing(item: number, typed?: string) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const items = [
    { value: 'sword', label: 'Sword' },
    { value: 'bell', label: 'Bell' },
  ]
  const templates = ENTITY_TEMPLATES.filter(({ id }) => id === 'item')
  let made: { name?: string; itemId?: string } | null = null
  presentNewThingDialog(window, { templates, existingNames: [], items }, (_template, { name, itemId }) => {
    made = { name, itemId }
  })
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  const page = pages?.get_visible_page()
  const name = page && find(page, (widget) => widget instanceof Adw.EntryRow)
  if (typed !== undefined) name?.set_text(typed)
  if (page) listOf(page, 'Which item is it?')[item]?.activate()
  const create = page && find(page, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'Create')
  create?.emit('clicked')
  window.destroy()
  return made
}

/** Open the card for an enemy, choose what it does by the number of its row, and create it: what comes out. */
export function newEnemyThatDoes(row: number) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  let made: Pick<NewThingAnswers, 'behaviour' | 'figure'> | null = null
  const options: NewThingOptions = {
    templates: offeredTemplates().filter(({ id }) => id === 'enemy'),
    existingNames: [],

    items: [],
    figuresOf: () =>
      ['plum', 'corn', 'beetle'].map((id) => ({ id, label: id, picture: Gdk.Paintable.new_empty(16, 16) })),
  }
  presentNewThingDialog(window, options, (_template, { behaviour, figure }) => {
    made = { behaviour, figure }
  })
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  pressCard(cell)
  const page = pages?.get_visible_page() ?? null
  const choice = page && find(page, (widget) => widget instanceof BehaviourChoiceGroup)
  const check = choice && find(choice, (w): w is Gtk.CheckButton => w instanceof Gtk.CheckButton && isInRow(w, row))
  check?.set_active(true)
  pressIn(page, 'Create')
  window.destroy()
  return made
}

function isInRow(widget: Gtk.Widget, row: number): boolean {
  return (widget.get_ancestor(Gtk.ListBoxRow.$gtype) as Gtk.ListBoxRow | null)?.get_index() === row
}

function pressIn(root: Gtk.Widget | null, label: string): void {
  const button = root && find(root, (w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === label)
  button?.emit('clicked')
}

/** Make a chest straight away and answer `row` to what is inside, `null` for later; what comes out. */
export function newChest(row: string | null) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const [chest] = ENTITY_TEMPLATES.filter(({ id }) => id === 'chest')
  const items = [{ value: 'bell', label: 'Bell' }]
  let made: string | undefined | null = null
  const options = { templates: ENTITY_TEMPLATES, existingNames: [], items }
  presentNewThingDialog(window, options, (_id, { itemId }) => (made = itemId), chest)
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const first = pages?.get_visible_page() ?? null
  if (row === null) pressIn(first, 'Decide later')
  else (first && find(first, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.title === row))?.activate()
  pressIn(pages?.get_visible_page() ?? null, 'Create')
  window.destroy()
  return made
}

/** Make a new item called `name` for a new chest: what Create hands over. */
export async function newChestWithNew(name: string) {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.present()
  const only = ENTITY_TEMPLATES.find(({ id }) => id === 'chest')
  const sheet = { data: { id: 'town', columns: 1, sprites: [{ id: 4, col: 0, row: 0, tags: ['fish'] }] } }
  const pictureSheet = watched(async () => ({ ...sheet, getSprite: () => null }) as never)
  let answers: NewThingAnswers | null = null
  const options: NewThingOptions = {
    templates: [],
    existingNames: [],
    items: [],
    pictures: {
      spriteSets: [{ value: 'town', label: 'Town' }],
      pictureSheet,
    },
  }
  presentNewThingDialog(window, options, (_id, given) => (answers = given), only)
  const dialog = window.get_visible_dialog()
  if (dialog) find(dialog, (w): w is Adw.ButtonRow => w instanceof Adw.ButtonRow)?.activate()
  const question = window.get_visible_dialog() as Adw.AlertDialog
  find(question, (w): w is Gtk.Entry => w instanceof Gtk.Entry)?.set_text(name)
  question.emit('response', 'create')
  question.force_close()
  // The new item is handed over with the picture that fits its name, which is looked for in them.
  await until(pictureSheet.isAnswered)
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  pressIn(pages?.get_visible_page() ?? null, 'Create')
  window.destroy()
  const { newItem, newItemPicture } = (answers ?? {}) as NewThingAnswers
  return { newItem, newItemPicture }
}

/** The page of a new chest with one item that has a picture: each row, and what its picture was drawn from. */
export async function chestPictures(): Promise<string[]> {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const only = ENTITY_TEMPLATES.find(({ id }) => id === 'chest')
  const items = [
    { value: 'bell', label: 'Bell', picture: { spriteSetId: 'town', spriteId: 4 } },
    { value: 'rope', label: 'Rope' },
  ]
  const drawn = new Map<unknown, string>()
  const pictureSheet = watched(async (set: string) => ({
    getSprite: (id: number) => ({
      createPaintable: () => {
        const paintable = Gdk.Paintable.new_empty(16, 16)
        drawn.set(paintable, `${set} ${id}`)
        return paintable
      },
    }),
  }))
  const options = { templates: [], existingNames: [], items, pictureSheet } as unknown as NewThingOptions
  presentNewThingDialog(window, options, () => {}, only)
  await until(pictureSheet.isAnswered)
  const shown = items.map(({ label }) => {
    const row = find(window, (w): w is Adw.ActionRow => w instanceof Adw.ActionRow && w.get_title() === label)
    const image = row && find(row, (w): w is Gtk.Image => w instanceof Gtk.Image)
    return `${label}: ${drawn.get(image?.get_paintable()) ?? ''}`
  })
  window.destroy()
  return shown
}

/** The field for the name of a new person: what is marked in it when nobody typed yet, and after `typed` while the page still came. */
export async function markedAfter(typed: string | null): Promise<string> {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  const [only] = ENTITY_TEMPLATES.filter(({ id }) => id === 'npc')
  presentNewThingDialog(window, { templates: [only], existingNames: [], items: [] }, () => {})
  // A person meets the cards once the dialog has come up. It has no signal for that, and gives the keyboard then, too.
  await turn(600)
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  pressCard(grid?.get_child_at_index(0))
  const page = pages?.get_visible_page()
  const entry = page && find(page, (widget) => widget instanceof Adw.EntryRow)
  if (!entry) throw new Error('no field for the name')
  if (typed !== null) {
    entry.grab_focus()
    entry.set_text(typed)
    entry.set_position(-1)
  }
  let isShown = false
  page?.connect('shown', () => {
    isShown = true
  })
  // The push takes a quarter of a second, and none at all without animations.
  for (let i = 0; i < 50 && !isShown; i++) await turn(20)
  // The keyboard is given in the first quiet moment after that.
  await turn(100)
  const [isMarked, from, to] = entry.get_selection_bounds()
  window.destroy()
  return isMarked ? entry.get_text().slice(from, to) : ''
}
