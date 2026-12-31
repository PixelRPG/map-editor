/** The widget half of `bars-step-back.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { pumpUntil } from '../editor/pixel-probe.ts'
import { BarsStepBack } from './bars-step-back.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

/** A canvas with one bar over it, and a hand that has no device: its events go to the listener itself. */
export class BarsRig {
  isAllowed = true
  private readonly canvas = new Gtk.Box({ focusable: true, hexpand: true, vexpand: true })
  private readonly button = new Gtk.Button({ label: 'Pencil' })
  private readonly bar = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START })
  private readonly window: Gtk.Window
  private readonly stepBack: BarsStepBack

  constructor() {
    Adw.init()
    this.bar.append(this.button)
    const overlay = new Gtk.Overlay({ child: this.canvas })
    overlay.add_overlay(this.bar)
    this.window = new Gtk.Window({ defaultWidth: 360, defaultHeight: 640, child: overlay })
    this.stepBack = new BarsStepBack({ canvas: this.canvas, bars: [this.bar], mayStepBack: () => this.isAllowed })
    this.window.present()
    pumpUntil(() => this.button.get_mapped(), 'the bar over the canvas')
    this.focusCanvas()
  }

  get isAway(): boolean {
    return this.bar.has_css_class('stepped-back')
  }

  focusCanvas(): void {
    this.canvas.grab_focus()
  }

  focusBar(): void {
    this.button.grab_focus()
  }

  press(): void {
    this.send(Gdk.EventType.BUTTON_PRESS, 100, 100)
  }

  moveBy(px: number): void {
    this.send(Gdk.EventType.MOTION_NOTIFY, 100 + px, 100)
  }

  letGo(): void {
    this.send(Gdk.EventType.BUTTON_RELEASE, 100, 100)
  }

  scroll(): void {
    this.send(Gdk.EventType.SCROLL, 100, 100)
  }

  untilBack(): void {
    pumpUntil(() => !this.isAway, 'the bars are back')
  }

  close(): void {
    this.window.destroy()
  }

  private send(type: Gdk.EventType, x: number, y: number): void {
    const event = { get_event_type: () => type, get_position: () => [true, x, y] }
    ;(this.stepBack as unknown as { _onEvent(event: unknown): void })._onEvent(event)
  }
}
