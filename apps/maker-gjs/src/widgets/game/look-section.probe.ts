/**
 * The widget half of `look-section.probe.spec.ts`, loaded lazily so no other
 * bundle sees `gi://`.
 */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { paintBaseSkin, resolveUiSkin, type UiSkin } from '@pixelrpg/engine'

import { lookChoices } from '../../services/look-page.model.ts'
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
  const name = (choice: Gtk.Widget) => choice.get_tooltip_text() ?? labelIn(choice) ?? ''
  const all = { skins: section._skins, tints: section._tints }
  return {
    sent,
    show: (skin: UiSkin | undefined) => {
      const resolved = resolveUiSkin(skin)
      section.setLook({ skin, choices: lookChoices(skin), drawn: { skin: resolved, picture: paintBaseSkin(resolved) } })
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
