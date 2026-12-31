import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil } from './pixel-probe.ts'
import type { FirstStepsTask } from './first-steps-card.ts'
import { RightInspector } from './right-inspector.ts'
import { SceneEditor, type SceneEditorLayout } from './scene-editor.ts'

export { hasDisplay } from './pixel-probe.ts'

/** The longest task of the app, in German. */
export const LONG_TASK: FirstStepsTask = {
  task: 'Stell eine volle Truhe auf',
  number: 2,
  total: 5,
  folded: false,
}

/** The words on the tab a tip about the Selected page points at. */
export function selectedTabWords(): string[] {
  const words = (widget: Gtk.Widget): string[] => {
    const found = widget instanceof Gtk.Label ? [widget.get_text()] : []
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...words(child))
    return found
  }
  const inspector = new RightInspector()
  const window = new Adw.Window({ content: inspector })
  const texts = words(inspector.selectedTab)
  window.destroy()
  return texts
}

/** A scene editor with the first-steps card up, in a window of its own. */
export class FirstStepsRig {
  readonly editor = new SceneEditor()
  readonly heard: string[] = []
  private readonly canvas = new Gtk.Box({ focusable: true, hexpand: true, vexpand: true })
  private readonly window: Adw.Window

  constructor(layout: SceneEditorLayout, width: number, height: number) {
    loadPackageStyles()
    this.window = new Adw.Window({ defaultWidth: width, defaultHeight: height, content: this.editor })
    this.editor.setEngine(this.canvas)
    this.editor.setLayout(layout)
    if (height < 480) this.editor.setLow(true, null)
    this.editor.firstSteps.connect('help-requested', () => this.heard.push('help'))
    this.editor.firstSteps.connect('folded-changed', (_c, folded) => {
      this.heard.push(folded ? 'fold' : 'unfold')
      this.show({ ...LONG_TASK, folded })
    })
    this.show(LONG_TASK)
    this.window.present()
    pumpUntil(() => this.editor.firstSteps.get_width() > 0, 'the card is laid out')
  }

  show(task: FirstStepsTask | null): void {
    this.editor.setFirstStepsTask(task)
  }

  get shown(): boolean {
    return this.editor.firstSteps.get_visible()
  }

  /** The lines after a new task is laid out. */
  settledLines(): number {
    pumpUntil(() => this.lines > 1, 'the longer task is laid out')
    return this.lines
  }

  get lines(): number {
    return (this.editor.firstSteps as unknown as { _task_label: Gtk.Label })._task_label.get_layout().get_line_count()
  }

  get helpIsIcon(): boolean {
    return (this.editor.firstSteps as unknown as { _help_button: Gtk.Button })._help_button.get_icon_name() !== null
  }

  get cut(): boolean {
    return (this.editor.firstSteps as unknown as { _task_label: Gtk.Label })._task_label.get_layout().is_ellipsized()
  }

  /** The buttons and pills the card lies on. */
  covered(): string[] {
    const editor = this.editor as unknown as Record<string, Gtk.Widget>
    const box = (widget: Gtk.Widget) => {
      const [, rect] = widget.compute_bounds(this.editor)
      return {
        x: rect.get_x(),
        y: rect.get_y(),
        right: rect.get_x() + rect.get_width(),
        bottom: rect.get_y() + rect.get_height(),
      }
    }
    const card = box(this.editor.firstSteps)
    return [
      '_context_handle',
      '_editing_handle',
      '_tools_bar_slot_phone',
      '_history_bar_slot_phone',
      '_floating_play',
    ].filter((name) => {
      if (!editor[name].get_mapped()) return false
      const other = box(editor[name])
      return card.x < other.right && other.x < card.right && card.y < other.bottom && other.y < card.bottom
    })
  }

  /** Press the focused button, as Enter does. */
  press(): void {
    ;(this.window.get_focus() as Gtk.Button | null)?.emit('clicked')
  }

  focusCard(): void {
    this.editor.firstSteps.focusButton()
  }

  /** Move on with Tab. */
  tab(): void {
    this.window.child_focus(Gtk.DirectionType.TAB_FORWARD)
  }

  close(): void {
    this.window.destroy()
  }
}
