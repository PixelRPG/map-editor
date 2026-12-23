/**
 * The widget half of `look-section.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { paintBaseSkin, resolveUiSkin, type UiSkin } from '@pixelrpg/engine'

import { lookChoices } from '../../services/look-page.model.ts'
import { lettersOn } from '../../services/skin-check.ts'
import { lookScreenModel } from '../../services/look-screen.model.ts'
import { LookSection } from './look-section.ts'

export { hasDisplay } from '../display.probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function children(box: Gtk.FlowBox): Gtk.FlowBoxChild[] {
  const found: Gtk.FlowBoxChild[] = []
  for (let child = box.get_child_at_index(0); child; child = box.get_child_at_index(found.length)) found.push(child)
  return found
}

function labelIn(widget: Gtk.Widget): string | null {
  if (widget instanceof Gtk.Label) return widget.get_label()
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const label = labelIn(child)
    if (label) return label
  }
  return null
}

export function openLook() {
  const section = new LookSection()
  const window = new Gtk.Window({ defaultWidth: 360, defaultHeight: 720, child: section })
  window.present()
  const sent: string[] = []
  section.connect('skin-chosen', (_s, id) => sent.push(`skin ${id}`))
  section.connect('tint-chosen', (_s, colour) => sent.push(`tint ${colour}`))
  section.connect('letters-chosen', (_s, letters) => sent.push(`letters ${letters}`))
  section.connect('corner-chosen', (_s, insets) => sent.push(`corner ${insets}`))
  section.connect('edges-chosen', (_s, edges) => sent.push(`edges ${edges}`))
  section.connect('save-template', () => sent.push('template'))
  section.connect('choose-picture', () => sent.push('picture'))
  const name = (choice: Gtk.Widget) => choice.get_tooltip_text() ?? labelIn(choice) ?? ''
  const all = { skins: section._skins, tints: section._tints }
  return {
    sent,
    section,
    show: (skin: UiSkin | undefined) => {
      const resolved = resolveUiSkin(skin)
      const drawn = { skin: resolved, picture: paintBaseSkin(resolved) }
      section.setLook({
        skin,
        choices: lookChoices(skin),
        drawn,
        letters: lettersOn(drawn),
        screen: lookScreenModel({}, 16),
      })
      settle()
    },
    openMore: () => {
      section._more_row.set_expanded(true)
      settle()
    },
    names: (from: keyof typeof all) => children(all[from]).map(name),
    chosen: (from: keyof typeof all) =>
      children(all[from])
        .filter((choice) => choice.has_css_class('chosen'))
        .map(name),
    tap: (from: keyof typeof all, wanted: string) =>
      children(all[from])
        .find((choice) => name(choice) === wanted)
        ?.activate(),
    /** The smallest side of anything to tap. */
    smallest: () =>
      Math.min(
        ...[...children(all.skins), ...children(all.tints)].flatMap((c) => [
          c.measure(Gtk.Orientation.HORIZONTAL, -1)[0],
          c.measure(Gtk.Orientation.VERTICAL, -1)[0],
        ]),
      ),
    close: () => window.destroy(),
  }
}
