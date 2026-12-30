/** So often a page that waits for a game asks whether there is one. */
const ASK_MS = 3_000
/** Longer than an app takes that opens a big map just now. */
const PATIENCE_MS = 4_000

type Ask = (url: string, how: { cache: 'no-store'; signal: AbortSignal }) => Promise<Pick<Response, 'ok'>>

/**
 * Whether the app is still there that this page came from. Asked before the
 * page is loaded anew: without it the browser would show a page of its own
 * instead, with words about servers.
 */
export async function isSomebodyThere(ask: Ask = fetch, patienceMs = PATIENCE_MS): Promise<boolean> {
  const callOff = new AbortController()
  const timer = setTimeout(() => callOff.abort(), patienceMs)
  try {
    return (await ask('/', { cache: 'no-store', signal: callOff.signal })).ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

type Sight = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>

/**
 * Calls `onThere` once, when somebody is there. Asks now and then while the
 * page is seen, and at once when somebody comes back to it. Returns how to stop.
 */
export function whenSomebodyIsThere(
  page: Sight,
  onThere: () => void,
  isThere: () => Promise<boolean> = isSomebodyThere,
  everyMs = ASK_MS,
): () => void {
  let isAsking = false
  let isOver = false
  const look = async () => {
    if (page.hidden || isAsking) return
    isAsking = true
    const isNow = await isThere()
    isAsking = false
    if (!isNow || isOver) return
    stop()
    onThere()
  }
  const timer = setInterval(look, everyMs)
  const stop = () => {
    isOver = true
    clearInterval(timer)
    page.removeEventListener('visibilitychange', look)
  }
  page.addEventListener('visibilitychange', look)
  return stop
}
