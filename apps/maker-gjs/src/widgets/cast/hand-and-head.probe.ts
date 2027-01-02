import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SheetPoints } from '@pixelrpg/engine'
import { PointCanvas } from '@pixelrpg/gjs'
import { atRest } from '@pixelrpg/gjs/at-rest'

import type { NamedPoints } from '../../services/figure-points-step.ts'
import type { ProjectStore } from '../../services/project-store.ts'
import { openGame, pause, settle } from '../every-page.probe.ts'

interface MoreParts {
  readonly _library_view: Gtk.Widget
  readonly _projectStore: ProjectStore
  readonly _toasts: { readonly _liveToasts: ReadonlySet<Adw.Toast> }
}

const everything = (widget: Gtk.Widget): Gtk.Widget[] => {
  const found = [widget]
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...everything(child))
  return found
}

async function until<T>(look: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 100; i++) {
    settle()
    const found = look()
    if (found) return found
    await pause(50)
  }
  throw new Error('it never came')
}

export { hasDisplay } from '../display.probe.ts'

/** The page of a figure of the harvest, and the way into "Hand and head". */
export async function handAndHead(size?: Parameters<typeof openGame>[0]) {
  const { window, parts, act, close } = await openGame(size, undefined, false)
  const { _library_view: library, _projectStore: store } = parts as unknown as MoreParts
  // The window gets the layout of a phone with its first frames.
  await atRest(window)
  act('mode', 'library')
  act('library-chip', 'characters')
  const row = () =>
    everything(library).find(
      (widget): widget is Adw.ActionRow => widget instanceof Adw.ActionRow && widget.get_name() === 'points-row',
    )
  const dialog = () => window.get_visible_dialog()
  const toasts = () => [...(parts as unknown as MoreParts)._toasts._liveToasts]
  return {
    window,
    close,
    dialog,
    store,
    /** What an assistant puts right, as it comes through the door. */
    async assistantSets(sheet: string, points: NamedPoints) {
      const outcome = await window.assistant.do({ do: 'points', spriteSetId: sheet, points })
      settle()
      return outcome
    },
    said: () =>
      toasts().map((toast) => (toast.get_custom_title() as Gtk.Label | null)?.get_label() ?? toast.get_title()),
    undoLast() {
      toasts().at(-1)?.emit('button-clicked')
      settle()
    },
    async figure(id: string) {
      act('open-character', id)
      // Its page is filled once it is on the screen, and a phone goes there first.
      await until(() => row()?.get_parent()?.get_mapped())
      await atRest(window)
      return row()?.get_visible() ?? false
    },
    points: (sheet: string): SheetPoints | undefined => store.resource?.spriteSets.get(sheet)?.data?.points,
    async open() {
      row()?.activate()
      const page = await until(() => dialog())
      settle()
      const parts = everything(page)
      const canvases = parts.filter((widget): widget is PointCanvas => widget instanceof PointCanvas)
      const button = (name: string) =>
        parts.find((widget): widget is Gtk.Button => widget instanceof Gtk.Button && widget.get_name() === name)
      const kinds = parts.find((widget): widget is Adw.ToggleGroup => widget instanceof Adw.ToggleGroup)
      return {
        page,
        canvases,
        places: () => canvases.map(({ side, place }) => [side.facing, place.x, place.y]),
        choose(which: 'hand' | 'head') {
          kinds?.set_active_name(which)
          settle()
        },
        canTakeBack: () => button('guessed')?.get_sensitive() ?? false,
        async press(name: 'guessed' | 'save' | 'cancel') {
          button(name)?.emit('clicked')
          settle()
          if (name !== 'guessed') await until(() => dialog() !== page)
        },
      }
    },
  }
}
