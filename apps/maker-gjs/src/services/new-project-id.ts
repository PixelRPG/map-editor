import GLib from '@girs/glib-2.0'

/**
 * An id for a game that begins now. Saved games are filed by it, so two games
 * must never share one. Plain, so it is the name of its saves folder as it is
 * (`saveFolderName`).
 */
export function newProjectId(): string {
  return `game-${GLib.uuid_string_random()}`
}
