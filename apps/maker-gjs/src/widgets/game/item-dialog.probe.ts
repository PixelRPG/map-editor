/**
 * The widget half of `item-dialog.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { type ActionData, textLanguages } from '@pixelrpg/engine'
import { until, watched } from '@pixelrpg/engine/until'
import type { ComponentRefOptions } from '@pixelrpg/gjs'

import type { Wardrobe } from '../../services/clothes.ts'
import { EMPTY_ITEM_DRAFT, type ItemDraft } from '../../services/items-edit.ts'
import { presentItemDialog } from './item-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function all(widget: Gtk.Widget): Gtk.Widget[] {
  const found = [widget]
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child))
  return found
}

/** Press Save while the item is there, gone, and back again. */
export function savingAGoneItem() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  let isThere = false
  let asked = 0
  let closed = false
  const form = presentItemDialog(
    host,
    {
      title: 'Change item',
      draft: { ...EMPTY_ITEM_DRAFT, name: 'Key' },
      saveLabel: 'Save',
      refOptions: {},
      fullView: false,
    },
    () => {
      asked++
      return isThere
    },
  )
  form.dialog.connect('closed', () => {
    closed = true
  })
  settle()
  const banner = all(form.dialog).find((w): w is Adw.Banner => w instanceof Adw.Banner)
  const save = form.dialog.get_default_widget() as Gtk.Button | null
  if (!banner || !save) throw new Error('item form without its banner or Save')
  const now = () => ({ told: banner.get_revealed(), maySave: save.get_sensitive(), asked, closed })
  const states = [now()]
  save.emit('clicked')
  states.push(now())
  save.emit('clicked')
  states.push(now())
  isThere = true
  form.setGone(false)
  states.push(now())
  save.emit('clicked')
  settle()
  states.push(now())
  form.dialog.force_close()
  window.destroy()
  return states
}

/** Open the form for a new item, or for "Key"; the title of the row the first letter goes into, if it is one. */
export function firstLetterGoesTo(name: string): string | null {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  const form = presentItemDialog(
    host,
    {
      title: 'Add item',
      draft: { ...EMPTY_ITEM_DRAFT, name },
      saveLabel: 'Add',
      refOptions: {},
      fullView: false,
    },
    () => true,
  )
  settle()
  // The dialog's own word for it: the window's focus follows only with a drawn frame.
  let widget = form.dialog.get_focus()
  while (widget && !(widget instanceof Adw.EntryRow)) widget = widget.get_parent()
  const title = widget instanceof Adw.EntryRow ? widget.title : null
  form.dialog.force_close()
  window.destroy()
  return title
}

/** Open an item with a picture, take the picture away and save. */
export async function pictureOfItem() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  let saved: { spriteSetId: string; spriteId: number } | null = null
  const form = presentItemDialog(
    host,
    {
      title: 'Change item',
      draft: { ...EMPTY_ITEM_DRAFT, name: 'Sword', spriteSetId: 'swords', spriteId: 3 },
      saveLabel: 'Save',
      refOptions: { spriteSets: [{ value: 'swords', label: 'Sword pictures' }] },
      fullView: false,
    },
    ({ spriteSetId, spriteId }) => {
      saved = { spriteSetId, spriteId }
      return true
    },
  )
  settle()
  const rows = all(form.dialog).filter((w): w is Adw.ActionRow => w instanceof Adw.ActionRow)
  const row = rows.find((r) => r.title === 'Picture')
  const takeAway = row && all(row).find((w): w is Gtk.Button => (w as Gtk.Button).iconName === 'user-trash-symbolic')
  if (!row || !takeAway) throw new Error('item form without its picture row')
  const now = () => ({
    says: row.subtitle,
    canTakeAway: takeAway.get_visible(),
    asksForANumber: rows.some((r) => r.title === 'Picture number'),
  })
  const before = now()
  takeAway.emit('clicked')
  settle()
  const after = now()
  ;(form.dialog.get_default_widget() as Gtk.Button).emit('clicked')
  form.dialog.force_close()
  window.destroy()
  return { before, after, saved }
}

/** Write on a new item, and save; then on one that heals, in both languages of the game. */
export function writingOnItem() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  const open = (useActions: ActionData[], refOptions: ComponentRefOptions = {}) => {
    let saved: ActionData[] = []
    const draft = { ...EMPTY_ITEM_DRAFT, name: 'Letter', useActions }
    const form = presentItemDialog(
      host,
      { title: 'Change item', draft, saveLabel: 'Save', refOptions, fullView: false },
      ({ useActions: now }) => {
        saved = now
        return true
      },
    )
    settle()
    const row = all(form.dialog).find((w): w is Adw.EntryRow => w instanceof Adw.EntryRow && w.title !== 'Name')
    if (!row) throw new Error('item form without its row for words')
    const save = () => {
      ;(form.dialog.get_default_widget() as Gtk.Button).emit('clicked')
      form.dialog.force_close()
      settle()
      return saved
    }
    return { form, row, save }
  }
  const letter = open([])
  letter.row.set_text('Come at noon.')
  const written = letter.save()
  const languages = textLanguages({ languages: { default: 'en', others: ['de'] } })
  const potion = open([{ id: 'heal', type: 'heal', amount: 1 }], { languages })
  const isOffered = potion.row.is_visible()
  potion.row.set_text('Drink me')
  const toggle = all(potion.row).find((w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'EN')
  toggle?.emit('clicked')
  potion.row.set_text('Trink mich')
  const drunk = potion.save()
  window.destroy()
  // An id is a new one each time.
  const withoutIds = (actions: ActionData[]) => actions.map(({ id: _id, ...action }) => action)
  return { written: withoutIds(written), isOffered, drunk: withoutIds(drunk) }
}

/** Call a new item "Key", and "Schlüssel" with the switch of the words on "Deutsch"; what the form saves. */
export function namingItem() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  let saved: Pick<ItemDraft, 'name' | 'otherNames'> | null = null
  const languages = textLanguages({ languages: { default: 'en', others: ['de'] } })
  const form = presentItemDialog(
    host,
    { title: 'Add item', draft: EMPTY_ITEM_DRAFT, saveLabel: 'Add', refOptions: { languages }, fullView: false },
    ({ name, otherNames }) => {
      saved = { name, otherNames }
      return true
    },
  )
  settle()
  const save = form.dialog.get_default_widget() as Gtk.Button
  const row = all(form.dialog).find((w): w is Adw.EntryRow => w instanceof Adw.EntryRow && w.title === 'Name')
  const toggle = all(form.dialog).filter((w): w is Gtk.Button => w instanceof Gtk.Button && w.get_label() === 'EN')
  if (!row || toggle.length !== 2) throw new Error('item form without its two switches')
  const isRefused = !save.get_sensitive()
  row.set_text('Key')
  const maySave = save.get_sensitive()
  // The switch beside the words changes the name too.
  toggle[1].emit('clicked')
  const shown = row.get_text()
  row.set_text('Schlüssel')
  save.emit('clicked')
  form.dialog.force_close()
  window.destroy()
  return { isRefused, maySave, shown, saved }
}

/**
 * The form of an item, new or not, that starts as `draft`: the picture it holds
 * after each of `names`, then, after the last of the few pictures is clicked and "Zorp"
 * typed. "Fish" is picture 1 of the game, "Coin" 2.
 */
export async function pictureOfForm(isNew: boolean, start: Partial<ItemDraft>, names: readonly string[]) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  const sprites = [['fish'], ['coin']].map((tags, i) => ({ id: i + 1, col: i, row: 0, tags }))
  const pictureSheet = watched(
    async () => ({ data: { id: 'town', columns: 2, sprites }, getSprite: () => null }) as never,
  )
  const refOptions = { spriteSets: [{ value: 'town', label: 'Town' }], pictureSheet }
  const draft = { ...EMPTY_ITEM_DRAFT, ...start }
  const form = presentItemDialog(
    host,
    { title: 'Item', draft, saveLabel: 'Add', isNew, refOptions, fullView: false },
    () => true,
  )
  // The name finds its picture in them, and a few to choose from are of them.
  await until(pictureSheet.isAnswered)
  const row = all(form.dialog).find((w): w is Adw.EntryRow => w instanceof Adw.EntryRow && w.title === 'Name')
  const after = (name: string) => {
    row?.set_text(name)
    return form.draft().spriteId
  }
  const shown = names.map(after)
  const few = all(form.dialog).find((w): w is Gtk.FlowBox => w instanceof Gtk.FlowBox)
  const button = few?.get_child_at_index(1)?.get_child()
  if (button instanceof Gtk.Button) button.emit('clicked')
  const picked = button ? after('Zorp') : null
  form.dialog.force_close()
  window.destroy()
  return { shown, picked }
}

/**
 * Press the pencil on the picture of an item, new or not, as the form opens and after another one is
 * chosen: whether the game has the item with that picture already, which whoever draws on it has to know.
 */
export async function pencilOnPicture(isNew: boolean): Promise<boolean[]> {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  const told: boolean[] = []
  const sprites = [['fish'], ['coin']].map((tags, i) => ({ id: i + 1, col: i, row: 0, tags }))
  const getSprite = () => ({ createPaintable: () => Gdk.Paintable.new_empty(16, 16) })
  const pictureSheet = watched(async () => ({ data: { id: 'town', columns: 2, sprites }, getSprite }))
  const refOptions = {
    spriteSets: [{ value: 'town', label: 'Town' }],
    pictureSheet,
    drawOnPicture: {
      fits: () => true,
      open: (_parent: unknown, _picture: unknown, { place }: { place: { isStored: boolean } }) =>
        told.push(place.isStored),
    },
  } as unknown as ComponentRefOptions
  const draft = { ...EMPTY_ITEM_DRAFT, name: 'Net', spriteSetId: 'town', spriteId: 1 }
  const form = presentItemDialog(
    host,
    { title: 'Item', draft, saveLabel: 'Save', isNew, refOptions, fullView: false },
    () => true,
  )
  const press = async () => {
    // Before that the pencil is not there, or still draws on the picture from before.
    await until(pictureSheet.isAnswered)
    const pencil = all(form.dialog).find((w) => w instanceof Gtk.Button && w.iconName === 'pencil-symbolic')
    if (!pencil?.get_visible()) throw new Error('no pencil on the picture')
    ;(pencil as Gtk.Button).emit('clicked')
  }
  await press()
  const few = all(form.dialog).find((w): w is Gtk.FlowBox => w instanceof Gtk.FlowBox)
  const other = few?.get_child_at_index(1)?.get_child()
  if (other instanceof Gtk.Button) {
    other.emit('clicked')
    await press()
  }
  form.dialog.force_close()
  window.destroy()
  return told
}

/** The form of an apron nobody has a picture of: one is chosen for the hero, somebody else gets it too, then the hero's is taken away. */
export function dressingFigures() {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 720 })
  const host = new Adw.Bin()
  window.set_content(host)
  window.present()
  const wardrobe: Wardrobe = {
    wearers: [
      { figure: 'child', name: 'Nia', isHero: true, outfit: [] },
      { figure: 'owl', name: 'Owl', isHero: true, outfit: [] },
      { figure: 'granny', name: 'Granny', isHero: false, outfit: [] },
    ],
    fitting: (figure) => (figure === 'owl' ? [] : [{ id: 'apron', name: 'Apron' }]),
    canDraw: () => false,
  }
  let saved: ItemDraft['sheets'] = []
  const draft: ItemDraft = { ...EMPTY_ITEM_DRAFT, name: 'Apron', kind: 'gear', slot: 'body' }
  const form = presentItemDialog(
    host,
    { title: 'Item', draft, saveLabel: 'Save', refOptions: {}, fullView: false, wardrobe: () => wardrobe },
    ({ sheets }) => {
      saved = sheets
      return true
    },
  )
  settle()
  const group = all(form.dialog).find(
    (w): w is Adw.PreferencesGroup => w instanceof Adw.PreferencesGroup && w.title === 'Seen on the figures',
  )
  if (!group) throw new Error('item form without its figures')
  const isShown = (w: Gtk.Widget) => w.get_visible() && !!w.get_parent()
  const rows = (root: Gtk.Widget) =>
    all(root).filter((w): w is Adw.ActionRow => w instanceof Adw.ActionRow && isShown(w))
  const row = (root: Gtk.Widget, title: string) => {
    const found = rows(root).find((r) => r.title === title)
    if (!found) throw new Error(`no row "${title}"`)
    return found
  }
  const now = () => ({
    says: group.description,
    rows: rows(group)
      .filter(({ title }) => title !== 'Wear it too')
      .map(({ title, subtitle, activatable }) => [title, subtitle, activatable]),
  })
  const states = [now()]
  row(group, 'Nia').emit('activated')
  settle()
  const chooser = window.get_visible_dialog()
  if (!chooser || chooser === form.dialog) throw new Error('nothing to choose from')
  row(chooser, 'Apron').emit('activated')
  settle()
  states.push(now())
  all(group)
    .find((w): w is Adw.ExpanderRow => w instanceof Adw.ExpanderRow)
    ?.set_expanded(true)
  states.push(now())
  row(group, 'Granny').emit('activated')
  settle()
  states.push(now())
  const takeAway = all(row(group, 'Nia')).find((w): w is Gtk.Button => w instanceof Gtk.Button)
  takeAway?.emit('clicked')
  settle()
  ;(form.dialog.get_default_widget() as Gtk.Button).emit('clicked')
  form.dialog.force_close()
  window.destroy()
  return { states, saved }
}
