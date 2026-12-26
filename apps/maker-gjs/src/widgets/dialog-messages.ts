import Adw from '@girs/adw-1'

/**
 * Where a message can be read while `dialog` covers the window. `null` for a
 * question: it is answered first, and what there is to say comes after it.
 */
export function messagesOf(dialog: Adw.Dialog): Adw.ToastOverlay | null {
  const child = dialog.get_child()
  return child instanceof Adw.ToastOverlay ? child : null
}

/**
 * Give every dialog of `window` a place for messages, for those of the window lie
 * behind it. `changed` hears each time another dialog is in front, or none.
 */
export function speakInDialogs(window: Adw.ApplicationWindow, changed: () => void): void {
  window.connect('notify::visible-dialog', () => {
    const dialog = window.get_visible_dialog()
    if (dialog && !(dialog instanceof Adw.AlertDialog)) makePlace(dialog)
    changed()
  })
}

/** It is not on the screen yet, so nothing in it notices that it moves. */
function makePlace(dialog: Adw.Dialog): void {
  const child = dialog.get_child()
  if (!child || child instanceof Adw.ToastOverlay) return
  const [focus, blue] = [dialog.get_focus(), dialog.get_default_widget()]
  dialog.set_child(null)
  dialog.set_child(new Adw.ToastOverlay({ child }))
  dialog.set_focus(focus)
  dialog.set_default_widget(blue)
}
