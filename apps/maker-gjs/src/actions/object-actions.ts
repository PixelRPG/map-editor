import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { gettext as _ } from 'gettext'
import { addAction } from './action-registry.ts'

/** What the entity-library actions need from the window. */
export interface ObjectActionsContext {
  hasProject(): boolean
  showToast(message: string): void
  /** Show the Library on its Things chip. */
  showThings(): void
  /** Open the two-page "New thing" dialog above whatever is open; beside a map the thing goes into the hand, elsewhere the Library shows it. */
  presentNewThing(): void
  createFromTemplate(templateId: string): void
  focusObject(id: string): void
  /** Promote a world object into the Cast roster, or demote it back. */
  toggleCastMember(id: string): void
  /** Delete a thing; empty id means the selected one. Undo rides the toast. */
  deleteThing(id?: string): void
  /** Ask for a name and make a second one; empty id means the selected one. */
  copyThing(id?: string): void
  /** Show everything of the game that could be carried. */
  presentCarriedThings(): void
  /** Go to the map with an entity in hand, ready to be put down. */
  placeOnMap(defId: string): void
}

/**
 * Entity-library navigation. The in-view paths are the "New thing"
 * dialog, the detail's "Place on map" pill and its "Character" switch;
 * these are their driveable forms. Each one lands on the Library's
 * Things chip first, except the dialog: whoever closes it is where they were.
 */
export function installObjectActions(group: Gio.SimpleActionGroup, ctx: ObjectActionsContext): void {
  // The "New thing" row's action: opens the template chooser. The
  // parameterless mirror of `win.new-character`; `new-object` below is
  // the one that skips the dialog and seeds a template straight away.
  const newThing = new Gio.SimpleAction({ name: 'new-thing' })
  newThing.connect('activate', () => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    ctx.presentNewThing()
  })
  addAction(group, newThing)

  const newObject = Gio.SimpleAction.new('new-object', GLib.VariantType.new('s'))
  newObject.connect('activate', (_a, parameter) => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    ctx.showThings()
    ctx.createFromTemplate(parameter?.get_string()[0] || 'npc')
  })
  addAction(group, newObject)

  const openObject = Gio.SimpleAction.new('open-object', GLib.VariantType.new('s'))
  openObject.connect('activate', (_a, parameter) => {
    const id = parameter?.get_string()[0]
    if (!id) return
    ctx.showThings()
    ctx.focusObject(id)
  })
  addAction(group, openObject)

  const toggleObjectCast = Gio.SimpleAction.new('toggle-object-cast', GLib.VariantType.new('s'))
  toggleObjectCast.connect('activate', (_a, parameter) => {
    const id = parameter?.get_string()[0]
    if (id) ctx.toggleCastMember(id)
  })
  addAction(group, toggleObjectCast)

  const carriedThings = new Gio.SimpleAction({ name: 'carried-things' })
  carriedThings.connect('activate', () => ctx.presentCarriedThings())
  addAction(group, carriedThings)

  // "Place on map" from the Things detail — the mirror of
  // `place-character`: things live in the entity library too, so the
  // thing's id IS the brush id.
  const placeThing = Gio.SimpleAction.new('place-thing', GLib.VariantType.new('s'))
  placeThing.connect('activate', (_a, parameter) => {
    const id = parameter?.get_string()[0]
    if (id) ctx.placeOnMap(id)
  })
  addAction(group, placeThing)

  // Empty target deletes the selected thing, so one menu model serves both
  // the detail "⋯" and a row's context menu. Asked first only on a map: the
  // toast's Undo is the way back.
  const deleteThing = Gio.SimpleAction.new('delete-thing', GLib.VariantType.new('s'))
  deleteThing.connect('activate', (_a, parameter) => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    ctx.showThings()
    ctx.deleteThing(parameter?.get_string()[0] || undefined)
  })
  addAction(group, deleteThing)

  const copyThing = Gio.SimpleAction.new('copy-thing', GLib.VariantType.new('s'))
  copyThing.connect('activate', (_a, parameter) => {
    if (!ctx.hasProject()) {
      ctx.showToast(_('Open a project first'))
      return
    }
    ctx.showThings()
    ctx.copyThing(parameter?.get_string()[0] || undefined)
  })
  addAction(group, copyThing)
}
