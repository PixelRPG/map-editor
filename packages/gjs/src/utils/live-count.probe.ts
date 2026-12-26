import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import System from 'system'

/** A turn of the main loop. A `WeakRef` keeps its target until the running job ends, so it has to be a real one. */
export function turn(ms: number): Promise<void> {
  return new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** Until `widget` is on the screen and was drawn, 3 s at most. */
export async function onScreen(widget: Gtk.Widget): Promise<void> {
  for (let i = 0; i < 150 && (!widget.get_mapped() || widget.get_width() === 0); i++) await turn(20)
  await turn(40)
}

/** For specs: how many of `rounds` objects are still alive once each was made, thrown away and collected. */
export async function countAlive(rounds: number, makeAndDiscard: () => object | Promise<object>): Promise<number> {
  const refs: WeakRef<object>[] = []
  for (let i = 0; i < rounds; i++) {
    refs.push(new WeakRef(await makeAndDiscard()))
    await turn(1)
  }
  await collect()
  return refs.filter((ref) => ref.deref()).length
}

/** For specs: the names of those that are still alive once everything was collected. */
export async function stillAlive(refs: ReadonlyMap<string, WeakRef<object>>): Promise<string[]> {
  await collect()
  return [...refs].filter(([, ref]) => ref.deref()).map(([name]) => name)
}

async function collect(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    System.gc()
    await turn(10)
  }
}
