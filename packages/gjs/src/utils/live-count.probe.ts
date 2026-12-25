import GLib from '@girs/glib-2.0'
import System from 'system'

/** A turn of the main loop. A `WeakRef` keeps its target until the running job ends, so it has to be a real one. */
function turn(ms: number): Promise<void> {
  return new Promise((resolve) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** For specs: how many of `rounds` objects are still alive once each was made, thrown away and collected. */
export async function countAlive(rounds: number, makeAndDiscard: () => object): Promise<number> {
  const refs: WeakRef<object>[] = []
  for (let i = 0; i < rounds; i++) {
    refs.push(new WeakRef(makeAndDiscard()))
    await turn(1)
  }
  for (let i = 0; i < 4; i++) {
    System.gc()
    await turn(10)
  }
  return refs.filter((ref) => ref.deref()).length
}
