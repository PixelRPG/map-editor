import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Controls that may be without a name of their own, each with what is around it, and why. Whoever adds a line
 * has listened to the control, or read what `accerciser` shows of it.
 */
const EXCEPTIONS: readonly (readonly [path: string, why: string])[] = [
  ['AdwExpanderRow', 'the keyboard goes to the row inside it, which reads the title'],
  ['GtkListItemWidget', 'an entry of a drop-down list: the words on it are read'],
  ['GtkListBox', 'a list: its rows are read, and it is no stop by itself'],
  ['GtkFlowBox', 'a grid: its cards are read'],
  ['GtkScrolledWindow', 'what is in it is read'],
  ['GtkViewport', 'what is in it is read'],
  ['GtkPopover', 'what is in it is read'],
  ['GtkPopoverMenu', 'what is in it is read'],
  ['GtkStack', 'its open page is read'],
  ['AdwPreferencesPage', 'what is in it is read'],
  ['AdwGizmo', 'the bottom sheet itself, part of libadwaita: what is on it is read'],
  ['AdwShortcutRow', "a row of libadwaita's own list of keys: the words on it are read"],
  ['GtkText < GtkSearchEntry < AdwClamp < GtkStack', 'the search libadwaita builds into its preferences'],
  ['GtkLabel', 'its text is its name, also where it can be selected'],
]
const isExcepted = (path: string) => EXCEPTIONS.some(([start]) => path === start || path.startsWith(`${start} < `))

const typeOf = (widget: Gtk.Widget): string => GObject.type_name_from_instance(widget as never) ?? ''

function* childrenOf(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield child
}

function hasWords(widget: Gtk.Widget): boolean {
  if (!widget.get_visible()) return false
  if (widget instanceof Gtk.Label && widget.get_text().trim()) return true
  return [...childrenOf(widget)].some(hasWords)
}

function hasOwnName(widget: Gtk.Widget): boolean {
  return (
    Gtk.test_accessible_has_property(widget, Gtk.AccessibleProperty.LABEL) ||
    Gtk.test_accessible_has_relation(widget, Gtk.AccessibleRelation.LABELLED_BY) ||
    !!widget.get_tooltip_text()
  )
}

/**
 * What a screen reader would say on `widget`. A button is read by the words on
 * it; the button in a menu button and the text in a field by what is around it.
 */
function hasName(widget: Gtk.Widget): boolean {
  if (hasOwnName(widget)) return true
  if (widget instanceof Gtk.Button || widget instanceof Gtk.CheckButton) {
    if (hasWords(widget)) return true
  }
  const parent = widget.get_parent()
  const isPartOf = parent instanceof Gtk.MenuButton || (widget instanceof Gtk.Text && parent instanceof Gtk.Editable)
  return isPartOf && !!parent && hasOwnName(parent)
}

function pathOf(widget: Gtk.Widget): string {
  const names: string[] = []
  for (let up: Gtk.Widget | null = widget; up && names.length < 6; up = up.get_parent()) names.push(typeOf(up))
  return names.join(' < ')
}

/**
 * The controls below `root` the keyboard can reach and a screen reader has no word
 * for, each with what is around it. Only pages that are not hidden count, shown or
 * not. It needs GTK to keep what it would tell (`GTK_A11Y=test`), see
 * {@link canReadNames}.
 */
export function unnamedControls(root: Gtk.Widget): string[] {
  if (!root.get_visible()) return []
  const isStop = root.get_focusable() && root.get_can_focus() && !isExcepted(pathOf(root))
  const own = isStop && !hasName(root) ? [pathOf(root)] : []
  return [...own, ...[...childrenOf(root)].flatMap(unnamedControls)]
}

/** The menu buttons on screen whose tip stays while their menu is open: it lies on the first entry ({@link quietTip}). */
export function loudMenuButtons(root: Gtk.Widget): string[] {
  if (!root.get_mapped()) return []
  if (root instanceof Gtk.MenuButton && root.get_tooltip_text() && root.get_sensitive()) {
    root.set_active(true)
    const isLoud = root.active && root.get_has_tooltip()
    root.set_active(false)
    return isLoud ? [`${root.get_tooltip_text()}: its tip covers its own menu`] : []
  }
  return [...childrenOf(root)].flatMap(loudMenuButtons)
}

/** Whether GTK keeps the names here at all; without that everything would look nameless. */
export function canReadNames(): boolean {
  const named = new Gtk.Button()
  named.update_property([Gtk.AccessibleProperty.LABEL], ['A name'])
  return Gtk.test_accessible_has_property(named, Gtk.AccessibleProperty.LABEL)
}
