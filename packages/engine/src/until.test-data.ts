/** Far more than a spec needs, also on a busy machine: what takes this long does not come any more. */
const LIMIT_MS = 20_000

/**
 * For a spec: waits until `isTrue`, never for a time that is long enough on a
 * quiet machine. After the limit it just returns, so that the `expect` that
 * follows can say what is there instead. It says so, for a spec where nothing
 * follows is green all the same, only slow.
 */
export async function until(isTrue: () => boolean): Promise<void> {
  const end = Date.now() + LIMIT_MS
  while (!isTrue()) {
    if (Date.now() >= end) {
      console.warn(`[until] waited ${LIMIT_MS / 1000} s for what did not come: ${isTrue}`)
      return
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 5))
  }
}
