/** The widget half of `map-messages.probe.spec.ts`: a map as large as a phone with messages over it. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Graphene from '@girs/graphene-1.0'
import { SignalScope } from '@pixelrpg/gjs'

import { MapMessages } from './map-messages.ts'

export { hasDisplay } from '../widgets/display.probe.ts'

/** A drag as the messages hear it: only `claimed` of its answers matters. */
interface Internals {
  _begin(drag: { set_state(state: Gtk.EventSequenceState): void }, x: number, y: number): void
  _over(x: number, y: number): void
  _end(x: number, y: number): void
}

export function openMap() {
  const settings = Gtk.Settings.get_default()
  const animated = settings?.gtk_enable_animations ?? true
  if (settings) settings.gtk_enable_animations = false
  const map = new Gtk.Box()
  const top = new Adw.ToastOverlay({
    child: new Adw.Bin(),
    canTarget: false,
    valign: Gtk.Align.START,
    heightRequest: 200,
  })
  const page = new Gtk.Overlay({ child: map })
  page.add_overlay(top)
  const usual = new Adw.ToastOverlay({ child: page })
  const kept = new Adw.ToastOverlay({ child: usual })
  const window = new Adw.Window({ content: kept, defaultWidth: 360, defaultHeight: 640 })
  const place = { isOnMap: true, mapId: 'village', sheet: 'peek' as 'peek' | 'half' | 'full' }
  const painted = { low: 0 }
  const ctx = {
    isOnMap: () => place.isOnMap,
    canvas: () => map,
    mapId: () => place.mapId,
    sheet: () => place.sheet,
  }
  const messages = new MapMessages([kept, usual], top, ctx, () => painted.low++)
  const signals = new SignalScope()
  messages.follow(signals)
  window.present()
  const heard: string[] = []
  const pump = (done: () => boolean, what: string) => {
    const until = Date.now() + 5000
    while (!done()) {
      if (Date.now() > until) throw new Error(`waited too long for ${what}`)
      while (GLib.MainContext.default().iteration(false));
      GLib.usleep(5000)
    }
  }
  pump(() => kept.get_height() > 0, 'the window')
  const toastIn = (overlay: Adw.ToastOverlay) => {
    for (let child = overlay.get_first_child(); child; child = child.get_next_sibling())
      if (child !== overlay.get_child()) return child
    return null
  }
  const buttonIn = (widget: Gtk.Widget): Gtk.Button | null => {
    if (widget instanceof Gtk.Button) return widget
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
      const hit = buttonIn(child)
      if (hit) return hit
    }
    return null
  }
  const middle = (widget: Gtk.Widget) => {
    const half = new Graphene.Point({ x: widget.get_width() / 2, y: widget.get_height() / 2 })
    const [, at] = widget.compute_point(kept, half)
    return [at.x, at.y] as const
  }
  const { _begin, _over, _end } = messages as unknown as Internals
  return {
    place,
    heard,
    painted,
    height: () => kept.get_height(),
    say(words: string) {
      const overlay = messages.place ?? usual
      const toast = new Adw.Toast({ title: words, buttonLabel: 'Undo', timeout: 0 })
      toast.connect('button-clicked', () => void heard.push(words))
      overlay.add_toast(toast)
      pump(() => (toastIn(overlay)?.get_height() ?? 0) > 0, 'the message')
      const widget = toastIn(overlay) as Gtk.Widget
      return {
        isAtTop: overlay === top,
        isPale: () => widget.has_css_class('see-through'),
        middle: () => middle(widget),
        button: () => middle(buttonIn(widget) as Gtk.Button),
        /** Whether a press on its words lands on the map. */
        letsThrough: () => {
          const [x, y] = middle(widget)
          return kept.pick(x - widget.get_width() / 2 + 20, y, Gtk.PickFlags.DEFAULT) === map
        },
      }
    },
    /** Press, move over the points and let go. Returns whether the map gets none of it. */
    stroke(...points: (readonly [number, number])[]) {
      let claimed = false
      const drag = {
        set_state: (state: Gtk.EventSequenceState) => {
          claimed = state === Gtk.EventSequenceState.CLAIMED
        },
      }
      _begin.call(messages, drag, ...points[0])
      if (!claimed) for (const point of points.slice(1)) _over.call(messages, ...point)
      _end.call(messages, ...points[points.length - 1])
      return claimed
    },
    goTo(mapId: string | null) {
      place.isOnMap = mapId !== null
      if (mapId) place.mapId = mapId
      messages.sync()
    },
    close() {
      signals.disconnectAll()
      window.destroy()
      if (settings) settings.gtk_enable_animations = animated
    },
  }
}
