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

/** A reading, as {@link watched} makes it. */
export type Watched<A extends unknown[], R> = ((...args: A) => Promise<R>) & { isAnswered(): boolean }

/**
 * For a spec: `read`, as something slow would be read, and whether all that was asked of it is
 * answered and whoever asked has gone on with it. Before the first question it is not.
 */
export function watched<A extends unknown[], R>(read: (...args: A) => Promise<R>): Watched<A, R> {
  let asked = 0
  let heard = 0
  const ask = async (...args: A): Promise<R> => {
    asked += 1
    try {
      return await read(...args)
    } finally {
      // Whoever asked goes on in this turn, and may ask for the next one there.
      setTimeout(() => {
        heard += 1
      }, 0)
    }
  }
  return Object.assign(ask, { isAnswered: () => asked > 0 && heard === asked })
}
